// EZD-3113 (2.5D build spec "Takeoff": "computed from the model on every change and never typed in"; "Finish and
// fixture quantities" row names; "Acceptance tests > Expected results"; AC-EZD-3113-1 to -4;
// vault/build/assumptions/EZD-3113.md). The sample kitchen (packages/geometry/src/fixtures/sample-kitchen.ts) in a
// real model store, its live takeoff run in the page (no Worker here), and the Takeoff table drawn to markup.
// Expected numbers are the spec's and the ticket's, worked by hand (wall-area.test.ts):
// - gross wall 540" x 96" = 51,840 sq in = 360.0 SF; door 32 x 80 = 2,560 and window 36 x 42 = 1,512 sq in, openings
//   4,072 sq in = 28.3 SF; net 47,768 sq in = 331.7 SF.
// - The door deleted: openings 1,512 sq in = 10.5 SF; net 51,840 - 1,512 = 50,328 sq in = 349.5 SF.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import type { FeatureReady } from '../../editor/features/types';
import { createModelStore, type ModelStore } from '../../editor/model/model-store';
import type { Objects } from '../../editor/model/patches';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { MessagesProvider } from '../../lib/messages';
import { createTakeoffRuns } from '../../lib/takeoff/takeoff-runs';
import { createTakeoffUi, type TakeoffUi } from '../../lib/takeoff/takeoff-ui';
import { catalogFor } from '../../server/messages/catalog';
import { SCREEN_MESSAGES } from '../../server/messages/screen-prefixes';
import * as job from '../../workers/takeoff-job';
import { lineLabel } from './labels';
import { startLiveTakeoff, type LiveTakeoffDeps } from './live-takeoff';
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

describe('EZD-3113 Takeoff view, current on every change', () => {
  it('AC-EZD-3113-1: the sample kitchen shows the spec’s quantities by the spec’s names', async () => {
    const store = kitchenStore();
    const ui = createTakeoffUi();
    const stop = startLiveTakeoff(ui, readyOf(store));
    await settled(ui);
    const html = draw(propsOf(ui, readyOf(store)));
    expect(qty(html, 'Floor area')).toBe('171.3');
    expect(qty(html, 'Flooring')).toBe('123.4');
    expect(qty(html, 'Wall area, gross')).toBe('360.0');
    expect(qty(html, 'Openings')).toBe('28.3');
    expect(qty(html, 'Drywall and paint, net')).toBe('331.7');
    expect(qty(html, 'Countertop length')).toBe('15.5');
    expect(qty(html, 'Base trim')).toBe('25.3');
    // The existing lines stay (cabinets by code and where each sits, EZD-3104: "Cabinet · B18 · North wall").
    expect(rowsOf(html).has('Cabinet · B18 · North wall')).toBe(true);
    stop();
  });

  it('AC-EZD-3113-1: the lines are named in labels.ts by the spec’s quantity names', () => {
    const lines = job.runTakeoff({
      objects: sampleKitchenModel(),
      settings: job.takeoffSettingsFrom(() => undefined),
    });
    const label = (item: string) => {
      const raw = lines.find((l) => l.item === item);
      expect(raw, item).toBeDefined();
      return lineLabel({ item, key: (raw as { key?: string | null }).key ?? null } as never, t as never);
    };
    expect(label('floor_area')).toBe('Floor area');
    expect(label('flooring')).toBe('Flooring');
    expect(label('wall_gross')).toBe('Wall area, gross');
    expect(label('openings')).toBe('Openings');
    expect(label('wall_net')).toBe('Drywall and paint, net');
    expect(label('base_trim')).toBe('Base trim');
    expect(label('countertop_length')).toBe('Countertop length');
  });

  it('AC-EZD-3113-2: with the view open, deleting the door updates openings and net; undo returns them', async () => {
    const store = kitchenStore();
    const ready = readyOf(store);
    const ui = createTakeoffUi();
    const stop = startLiveTakeoff(ui, ready);
    await settled(ui);
    const p = propsOf(ui, ready);

    store.applyEdit([{ id: doorOf(store), value: null }]);
    expect(ui.get().status).toBe('computing');
    await settled(ui);
    let html = draw(p);
    expect(qty(html, 'Openings')).toBe('10.5');
    expect(qty(html, 'Drywall and paint, net')).toBe('349.5');
    expect(qty(html, 'Wall area, gross')).toBe('360.0');

    store.undo();
    await settled(ui);
    html = draw(p);
    expect(qty(html, 'Openings')).toBe('28.3');
    expect(qty(html, 'Drywall and paint, net')).toBe('331.7');

    store.redo();
    await settled(ui);
    expect(qty(draw(p), 'Openings')).toBe('10.5');

    // A change from another user comes through the same store.
    store.undo();
    await settled(ui);
    store.applyRemote([{ id: doorOf(store), value: null }]);
    await settled(ui);
    expect(qty(draw(p), 'Openings')).toBe('10.5');
    stop();
  });

  it('AC-EZD-3113-3: a change made while Plan shows is in the table when Takeoff next opens, no stale number first', async () => {
    const store = kitchenStore();
    const ready = readyOf(store);
    const ui = createTakeoffUi();
    const stop = startLiveTakeoff(ui, ready);
    await settled(ui);
    // No table is drawn while Plan shows; the door is deleted.
    store.applyEdit([{ id: doorOf(store), value: null }]);
    await settled(ui);
    // The first drawing of the opened table already has the new numbers.
    const html = draw(propsOf(ui, ready));
    expect(qty(html, 'Openings')).toBe('10.5');
    expect(qty(html, 'Drywall and paint, net')).toBe('349.5');
    expect(html).not.toContain('28.3');
    expect(html).not.toContain('331.7');
    expect(html).not.toContain(messages['office.takeoff.recomputing'] as string);
    stop();
  });

  it('AC-EZD-3113-4: ten quick changes run one at a time and the table ends on the last model', async () => {
    const store = kitchenStore();
    const ready = readyOf(store);
    const ui = createTakeoffUi();
    let inFlight = 0;
    let most = 0;
    let runs = 0;
    const gates: (() => void)[] = [];
    const deps: LiveTakeoffDeps = {
      loadJob: async () => job,
      run: (j, input) => {
        runs++;
        inFlight++;
        most = Math.max(most, inFlight);
        return new Promise((resolve) => {
          gates.push(() => {
            inFlight--;
            resolve(j.runTakeoff(input));
          });
        });
      },
    };
    const stop = startLiveTakeoff(ui, ready, deps);
    const door = doorOf(store);
    // Ten changes in quick succession: the door written again, deleted, put back, ..., the tenth deletes it.
    const before = store.getState().objects.get(door)!;
    for (let i = 0; i < 10; i++) store.applyEdit([{ id: door, value: i % 2 === 1 ? null : before }]);
    expect(store.getState().objects.has(door)).toBe(false);
    // Let each run in flight end, one at a time, until none is left.
    await vi.waitFor(() => expect(gates.length).toBeGreaterThan(0));
    while (gates.length > 0) {
      gates.shift()!();
      await new Promise((r) => setTimeout(r, 0));
    }
    await settled(ui);
    expect(most).toBe(1);
    // The first run (the model as it started) and one more for the newest model; not one per change.
    expect(runs).toBeLessThanOrEqual(2);
    const html = draw(propsOf(ui, ready));
    expect(qty(html, 'Openings')).toBe('10.5');
    expect(qty(html, 'Drywall and paint, net')).toBe('349.5');
    stop();
  });

  it('a change starts a run at once, with no wait (no timer)', () => {
    vi.useFakeTimers();
    try {
      const run = vi.fn(() => new Promise<number>(() => {}));
      const r = createTakeoffRuns({ run, done: vi.fn(), failed: vi.fn() });
      r.poke();
      expect(run).toHaveBeenCalledTimes(1);
      r.poke();
      r.poke();
      expect(run).toHaveBeenCalledTimes(1);
      expect(r.busy()).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a run whose model changed while it ran is not shown; the next run’s answer is', async () => {
    const answers: ((v: number) => void)[] = [];
    const done = vi.fn();
    let model = 1;
    const r = createTakeoffRuns<number>({
      run: () => {
        const m = model;
        return new Promise((res) => answers.push(() => res(m)));
      },
      done,
      failed: vi.fn(),
    });
    r.poke();
    model = 2;
    r.poke();
    model = 3;
    r.poke();
    answers.shift()!(0);
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    expect(done).not.toHaveBeenCalled();
    answers.shift()!(0);
    await vi.waitFor(() => expect(done).toHaveBeenCalledWith(3));
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('while a sent version shows, the working copy’s answer is kept and shows again on Working copy', async () => {
    const store = kitchenStore();
    const ready = readyOf(store);
    const ui = createTakeoffUi();
    const stop = startLiveTakeoff(ui, ready);
    await settled(ui);
    ui.update({ source: { kind: 'version', id: 'v1', label: 'Version 1' }, lines: [], status: 'ready' });
    store.applyEdit([{ id: doorOf(store), value: null }]);
    await new Promise((r) => setTimeout(r, 10));
    expect(ui.get().lines).toEqual([]);
    ui.update({ source: { kind: 'live' } });
    await settled(ui);
    expect(qty(draw(propsOf(ui, ready)), 'Openings')).toBe('10.5');
    stop();
  });
});
