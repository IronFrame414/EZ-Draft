// EZD-661 (phase-57 EZD-661 "Inspector under Code: outlet size, removable strainer, trap seal protection (trap primer,
// barrier device, none)"; wording: vault/build/assumptions/EZD-661.md Settled row "Wording for Josh to confirm").
// Markup as glass-block.test.tsx.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { elements, textOf } from '../../../../test-harness/projects-markup';
import type { ObjectValue } from '../../../lib/outbox/model-api';
import { MessagesProvider } from '../../../lib/messages';
import { catalogFor } from '../../../server/messages/catalog';
import { createModelStore } from '../../model/model-store';
import { baseObjects, uid, F1 } from '../../tools/test-utils/fixtures';
import { InspectorPanel } from '../InspectorPanel';
import { floorDrainChange, floorDrainOf } from './floor-drain';

const DRAIN = uid(661);
const WASHER = uid(662);
type Attrs = Record<string, unknown>;

function objects(attrs: Attrs = {}): Map<string, ObjectValue> {
  const m = baseObjects() as Map<string, ObjectValue>;
  const fixture = (kind: string, more: Attrs, x: number): ObjectValue => ({
    type: 'fixture',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: { center: { x, y: 60 }, axis: { x: 1, y: 0 } },
      status: 'new',
      level: F1,
      attributes: { kind, width: 6, depth: 6, ...more },
    },
  });
  m.set(DRAIN, fixture('floor_drain', attrs, 60));
  m.set(WASHER, fixture('washer', { width: 27, depth: 30 }, 160));
  return m;
}

function render(objs: Map<string, ObjectValue>, id: string, canEdit = true): string {
  const store = createModelStore({ objects: objs });
  const ui = { ids: [id], selectMore: false };
  const selection = { getUi: () => ui, subscribe: () => () => {}, onDoubleClick: () => () => {} };
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <InspectorPanel store={store} selection={selection} canEdit={canEdit} drawing={null} />
    </MessagesProvider>,
  );
}
const one = (html: string, testId: string) => {
  const found = elements(html, testId);
  expect(found, testId).toHaveLength(1);
  return found[0]!;
};

describe('EZD-661 floor drain inspector', () => {
  it('a floor drain shows Outlet size, Removable strainer and Trap seal protection under Code, in the Settled words', () => {
    const html = render(objects(), DRAIN);
    const code = textOf(one(html, 'floor-drain-code').inner);
    for (const word of [
      'Code',
      'Outlet size',
      'Removable strainer',
      'Trap seal protection',
      'Not set',
      'Yes',
      'No',
      'Trap primer',
      'Barrier device',
      'None',
    ])
      expect(code, word).toContain(word);
    one(html, 'floor-drain-outlet-size');
    one(html, 'floor-drain-removable-strainer');
    one(html, 'floor-drain-trap-seal');
    // Nothing given reads Not set in each list.
    expect(html.match(/<option value="not_set" selected="">Not set<\/option>/g)).toHaveLength(3);
  });

  it('shows the stored values', () => {
    const html = render(
      objects({ outletSize: 2, removableStrainer: true, trapSealProtection: 'barrier_device' }),
      DRAIN,
    );
    expect(html).toMatch(/<option value="2" selected="">2&quot;<\/option>/);
    expect(html).toMatch(/<option value="yes" selected="">Yes<\/option>/);
    expect(html).toMatch(/<option value="barrier_device" selected="">Barrier device<\/option>/);
    expect(html).toMatch(/<option value="1.5">1-1\/2&quot;<\/option>/);
  });

  it('another fixture shows no floor drain fields', () => {
    expect(elements(render(objects(), WASHER), 'floor-drain-code')).toHaveLength(0);
  });

  it('disables the fields without Edit model', () => {
    const html = render(objects(), DRAIN, false);
    expect(html).toMatch(
      /data-testid="floor-drain-outlet-size"[^>]*disabled=""|disabled=""[^>]*data-testid="floor-drain-outlet-size"/,
    );
  });
});

describe('EZD-661 floor drain edits', () => {
  it('each edit is one undo step; Not set stores null', () => {
    const onCommit = vi.fn();
    const store = createModelStore({ objects: objects(), onCommit });
    const a = () => floorDrainOf(store.getState().objects, DRAIN)!.data.attributes;
    store.applyEdit([floorDrainChange(store.getState().objects, DRAIN, { outletSize: 1.5 })!]);
    store.applyEdit([floorDrainChange(store.getState().objects, DRAIN, { removableStrainer: false })!]);
    store.applyEdit([floorDrainChange(store.getState().objects, DRAIN, { trapSealProtection: 'trap_primer' })!]);
    expect(onCommit).toHaveBeenCalledTimes(3);
    expect([a().outletSize, a().removableStrainer, a().trapSealProtection]).toEqual([1.5, false, 'trap_primer']);
    store.undo();
    expect(a().trapSealProtection ?? null).toBeNull();
    store.applyEdit([floorDrainChange(store.getState().objects, DRAIN, { outletSize: null })!]);
    expect(a().outletSize).toBeNull();
    // No change, no edit; another fixture takes none.
    expect(floorDrainChange(store.getState().objects, DRAIN, { removableStrainer: false })).toBeNull();
    expect(floorDrainChange(store.getState().objects, WASHER, { outletSize: 2 })).toBeNull();
  });
});
