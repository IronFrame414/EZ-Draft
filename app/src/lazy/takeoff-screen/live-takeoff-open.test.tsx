// EZD-3113 AC-EZD-3113-3 ("A change made while Plan is showing is in the table when Takeoff is next opened, with no
// stale number shown first"): the Takeoff view opened while the change's run is still in flight shows no number from
// before the change, then the change's numbers when the run ends (sample kitchen, door 32" x 80" deleted: openings
// 28.3 -> 10.5 SF, net 331.7 -> 349.5 SF, AC-EZD-3113-2).
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import type { FeatureReady } from '../../editor/features/types';
import { createModelStore, type ModelStore } from '../../editor/model/model-store';
import type { Objects } from '../../editor/model/patches';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { MessagesProvider } from '../../lib/messages';
import { createTakeoffUi, type TakeoffUi } from '../../lib/takeoff/takeoff-ui';
import { catalogFor } from '../../server/messages/catalog';
import { SCREEN_MESSAGES } from '../../server/messages/screen-prefixes';
import * as job from '../../workers/takeoff-job';
import { startLiveTakeoff, type LiveTakeoffDeps } from './live-takeoff';
import { TakeoffPanel } from './TakeoffPanel';
import { TakeoffTable } from './TakeoffTable';
import type { TakeoffPartProps } from './use-takeoff-screen';

const PREFIXES: readonly string[] = SCREEN_MESSAGES['takeoff-screen'];
const messages = Object.fromEntries(
  Object.entries(catalogFor('office', 'en')).filter(([k]) => PREFIXES.some((p) => k.startsWith(p))),
);
const t = (key: string) => (messages[key] as string | undefined) ?? key;

function kitchenStore(): ModelStore {
  const objects: Objects = new Map(
    sampleKitchenModel().map((o) => [
      o.id,
      { type: o.type, schemaVersion: o.schema_version, data: o.data } as unknown as ObjectValue,
    ]),
  );
  return createModelStore({ objects, newId: (() => {
    let n = 0;
    return () => `00000000-0000-4000-8000-${(0xf000 + ++n).toString(16).padStart(12, '0')}`;
  })() });
}

function readyOf(store: ModelStore): FeatureReady {
  return {
    session: {
      store,
      defaults: { get: () => ({}), subscribe: () => () => {}, refresh: vi.fn(async () => {}) },
      model: { lockEpoch: 1, project: { name: 'Sample kitchen' } },
    },
    controllers: {
      selection: { select: vi.fn() },
      plan: { handle: { showObject: vi.fn(() => true) } },
    },
  } as unknown as FeatureReady;
}

const propsOf = (ui: TakeoffUi, ready: FeatureReady): TakeoffPartProps => ({
  ui,
  ready,
  projectId: '00000000-0000-4000-8000-000000000999',
  mayEdit: true,
  canSeeCosts: false,
});

const draw = (p: TakeoffPartProps) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={messages}>
      <TakeoffTable {...p} />
    </MessagesProvider>,
  );

const text = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&#x27;/g, "'").trim();

/** The table's line rows as label → quantity cell. */
function rowsOf(html: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const m of html.matchAll(/<tr[^>]*data-testid="takeoff-line"[^>]*>([\s\S]*?)<\/tr>/g)) {
    const cells = [...m[1]!.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => text(c[1]!));
    const [label, , qty] = cells;
    out.set(label!, [...(out.get(label!) ?? []), qty!]);
  }
  return out;
}

const qty = (html: string, label: string) => {
  const found = rowsOf(html).get(label);
  expect(found, label).toHaveLength(1);
  return found![0];
};

const doorOf = (store: ModelStore): string => {
  for (const [id, v] of store.getState().objects) {
    const attrs = (v.data as { attributes?: { kind?: string; width?: number } }).attributes;
    if (v.type === 'opening' && attrs?.kind === 'door' && attrs.width === 32) return id;
  }
  throw new Error('no 32" door');
};

const settled = (ui: TakeoffUi) => vi.waitFor(() => expect(ui.get().status).toBe('ready'));

beforeEach(() => {
  // The catalog specs read (GET /api/catalog?view=specs) has no server here; the map stays empty.
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
});
afterEach(() => vi.unstubAllGlobals());

const drawPanel = (p: TakeoffPartProps) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={messages}>
      <TakeoffPanel {...p} />
    </MessagesProvider>,
  );

describe('EZD-3113 the Takeoff view opened during a run', () => {
  it('AC-EZD-3113-3: opened while the change’s run is in flight, it shows no stale number, then the new numbers', async () => {
    const store = kitchenStore();
    const ready = readyOf(store);
    const ui = createTakeoffUi();
    const held: (() => void)[] = [];
    let holding = false;
    const deps: LiveTakeoffDeps = {
      loadJob: async () => job,
      run: (j, input) =>
        holding
          ? new Promise((resolve) => held.push(() => resolve(j.runTakeoff(input))))
          : Promise.resolve(j.runTakeoff(input)),
    };
    const stop = startLiveTakeoff(ui, ready, deps);
    await settled(ui);
    expect(qty(draw(propsOf(ui, ready)), 'Openings')).toBe('28.3');

    // On Plan, the door is deleted; its run is held in flight.
    holding = true;
    store.applyEdit([{ id: doorOf(store), value: null }]);
    await vi.waitFor(() => expect(held).toHaveLength(1));
    expect(ui.get().status).toBe('computing');

    // Takeoff opens now: neither the table nor the panel shows a number from before the change.
    const table = draw(propsOf(ui, ready));
    expect(rowsOf(table).size).toBe(0);
    expect(table).not.toContain('28.3');
    expect(table).not.toContain('331.7');
    expect(table).toContain(t('office.takeoff.recomputing'));
    const panel = drawPanel(propsOf(ui, ready));
    expect(panel).not.toContain('28.3');
    expect(panel).not.toContain('331.7');

    // The run ends: the view shows the change's numbers.
    held.shift()!();
    await settled(ui);
    const html = draw(propsOf(ui, ready));
    expect(qty(html, 'Openings')).toBe('10.5');
    expect(qty(html, 'Drywall and paint, net')).toBe('349.5');
    stop();
  });
});
