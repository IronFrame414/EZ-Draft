// EZD-666 (AC-EZD-666-2, -3; phase-58 EZD-666 "a microwave starts with Mount Over the range and Connection Cord and
// plug, a wall oven with Connection Hard-wired"; "Inspector in the S03d style (Q-0705): width, depth, Mount
// (microwave), Connection"; "Select, move, rotate, delete and undo as a fixture"; wording:
// vault/build/assumptions/EZD-666.md Settled row "Wording for Josh to confirm"). Markup as floor-drain.test.tsx.
// Expected values by hand: a 30" x 16" microwave placed at (60, 13) facing down covers x 45 to 75, y 5 to 21; an
// electric point at (70, 10) is inside it. Moved 48" east (x 93 to 123) the point is 93 - 70 = 23" from it.
import {
  buildDrawingList,
  parseStoredObject,
  type ModelObject,
  type StoredObject,
  type UtilityPointObject,
} from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { elements, textOf } from '../../../../test-harness/projects-markup';
import type { ObjectValue } from '../../../lib/outbox/model-api';
import { MessagesProvider } from '../../../lib/messages';
import { catalogFor } from '../../../server/messages/catalog';
import { mirrorChanges } from '../../edit/arrange-changes';
import { deleteChanges } from '../../edit/edit-changes';
import { createModelStore } from '../../model/model-store';
import { linkedFixture, utilitiesToMove } from '../../tools/fixture-geometry';
import { fixtureChoice, placeFixture, utilityChoice } from '../../tools/fixture-tool';
import { applyChanges, baseObjects, F1, idSeq, uid } from '../../tools/test-utils/fixtures';
import { levelModelObjects } from '../inspector-edits';
import { InspectorPanel } from '../InspectorPanel';
import { microwaveOvenChange, microwaveOvenOf } from './microwave-oven';

const MW = uid(1);
const WO = uid(2);
const WASHER = uid(3);
const POINT = uid(4);

// Placed from the Fixtures panel choices, as a click does.
function placed(): Map<string, ObjectValue> {
  let objects = baseObjects() as Map<string, ObjectValue>;
  const put = (
    choice: ReturnType<typeof fixtureChoice>,
    at: { x: number; y: number },
    n: number,
  ) => {
    const change = placeFixture(choice, at, {
      level: F1,
      objects: levelModelObjects(objects, F1),
      newId: idSeq(n),
      status: 'new',
    });
    expect(change).not.toBeNull();
    objects = applyChanges(objects, [change!]);
  };
  put(fixtureChoice('microwave'), { x: 60, y: 13 }, 1);
  put(fixtureChoice('wall_oven'), { x: 200, y: 13 }, 2);
  put(fixtureChoice('washer'), { x: 300, y: 15 }, 3);
  return objects;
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

// Save and reload: the stored value as JSON, read back through the schema.
function reload(objects: Map<string, ObjectValue>): ModelObject[] {
  const saved = JSON.parse(
    JSON.stringify(
      [...objects].map(([id, v]) => ({
        id,
        type: v.type,
        schema_version: v.schemaVersion,
        data: v.data,
      })),
    ),
  ) as StoredObject[];
  return saved.map((s) => {
    const r = parseStoredObject(s);
    expect(r.ok, s.type).toBe(true);
    return (r as { ok: true; object: ModelObject }).object;
  });
}
const attrsOf = (objects: readonly ModelObject[], id: string) => {
  const o = objects.find((x) => x.id === id);
  return o?.type === 'fixture' ? o.data.attributes : null;
};

describe('EZD-666 starting values', () => {
  it('a microwave starts Over the range and Cord and plug, a wall oven Hard-wired, at their starting sizes', () => {
    const back = reload(placed());
    expect(attrsOf(back, MW)).toEqual({
      kind: 'microwave',
      width: 30,
      depth: 16,
      mount: 'over_range',
      connection: 'cord',
    });
    expect(attrsOf(back, WO)).toEqual({
      kind: 'wall_oven',
      width: 30,
      depth: 24,
      connection: 'hardwired',
    });
    // Other kinds start with neither.
    expect(attrsOf(back, WASHER)).toEqual({ kind: 'washer', width: 27, depth: 30 });
  });
});

describe('EZD-666 inspector', () => {
  it('a microwave shows Width, Depth, Mount and Connection in the Settled words, with its values', () => {
    const html = render(placed(), MW);
    const fields = textOf(one(html, 'appliance-fields').inner);
    for (const word of [
      'Width',
      'Depth',
      'Mount',
      'Not set',
      'Over the range',
      'Countertop',
      'Built-in',
      'Drawer',
      'Connection',
      'Hard-wired',
      'Cord and plug',
    ])
      expect(fields, word).toContain(word);
    one(html, 'appliance-width');
    one(html, 'appliance-depth');
    one(html, 'appliance-mount');
    one(html, 'appliance-connection');
    expect(html).toMatch(/<option value="over_range" selected="">Over the range<\/option>/);
    expect(html).toMatch(/<option value="cord" selected="">Cord and plug<\/option>/);
  });

  it('a wall oven shows Connection and no Mount', () => {
    const html = render(placed(), WO);
    one(html, 'appliance-connection');
    expect(elements(html, 'appliance-mount')).toHaveLength(0);
    expect(html).toMatch(/<option value="hardwired" selected="">Hard-wired<\/option>/);
  });

  it('another fixture shows none of these fields', () => {
    expect(elements(render(placed(), WASHER), 'appliance-fields')).toHaveLength(0);
  });

  it('disables the fields without Edit model', () => {
    const html = render(placed(), MW, false);
    expect(html).toMatch(
      /data-testid="appliance-mount"[^>]*disabled=""|disabled=""[^>]*data-testid="appliance-mount"/,
    );
  });
});

describe('EZD-666 AC-2 edits', () => {
  it('Mount and Connection each edit the fixture as one undo step and survive save and reload with every value', () => {
    const onCommit = vi.fn();
    const store = createModelStore({ objects: placed(), onCommit });
    const now = () => microwaveOvenOf(store.getState().objects, MW)!.data.attributes;
    store.applyEdit([microwaveOvenChange(store.getState().objects, MW, { mount: 'countertop' })!]);
    store.applyEdit([
      microwaveOvenChange(store.getState().objects, MW, { connection: 'hardwired' })!,
    ]);
    store.applyEdit([microwaveOvenChange(store.getState().objects, WO, { connection: 'cord' })!]);
    store.applyEdit([microwaveOvenChange(store.getState().objects, MW, { width: 24, depth: 15 })!]);
    expect(onCommit).toHaveBeenCalledTimes(4);
    expect(now()).toMatchObject({
      mount: 'countertop',
      connection: 'hardwired',
      width: 24,
      depth: 15,
    });
    // One undo takes back the size alone; the next the oven's connection alone.
    store.undo();
    expect(now()).toMatchObject({
      mount: 'countertop',
      connection: 'hardwired',
      width: 30,
      depth: 16,
    });
    store.undo();
    expect(microwaveOvenOf(store.getState().objects, WO)!.data.attributes.connection).toBe(
      'hardwired',
    );
    store.redo();

    const back = reload(store.getState().objects as Map<string, ObjectValue>);
    expect(attrsOf(back, MW)).toEqual({
      kind: 'microwave',
      width: 30,
      depth: 16,
      mount: 'countertop',
      connection: 'hardwired',
    });
    expect(attrsOf(back, WO)).toEqual({
      kind: 'wall_oven',
      width: 30,
      depth: 24,
      connection: 'cord',
    });

    // A Countertop microwave draws its outline solid: four sides, 30" and 16".
    const list = buildDrawingList(
      { objects: back },
      { level: F1, dimensionTextPt: 10, roomHatch: null, roomLabelPt: 11 },
    );
    const lines = list.items.filter((i) => i.objectId === MW && i.kind === 'line');
    expect(
      lines
        .map((i) =>
          i.kind === 'line' ? Math.round(Math.hypot(i.to.x - i.from.x, i.to.y - i.from.y)) : 0,
        )
        .sort((a, b) => a - b),
    ).toEqual([16, 16, 30, 30]);
  });

  it('Not set stores null; no change makes no edit; a mount is refused on a wall oven and another kind takes none', () => {
    const store = createModelStore({ objects: placed() });
    store.applyEdit([microwaveOvenChange(store.getState().objects, MW, { mount: null })!]);
    expect(microwaveOvenOf(store.getState().objects, MW)!.data.attributes.mount).toBeNull();
    expect(microwaveOvenChange(store.getState().objects, MW, { connection: 'cord' })).toBeNull();
    expect(microwaveOvenChange(store.getState().objects, WO, { mount: 'drawer' })).toBeNull();
    expect(
      microwaveOvenChange(store.getState().objects, WASHER, { connection: 'cord' }),
    ).toBeNull();
    expect(microwaveOvenChange(store.getState().objects, MW, { width: 0 })).toBeNull();
  });
});

describe('EZD-666 AC-3 move, turn and delete like a fixture', () => {
  const withPoint = () => {
    const objects = placed();
    const change = placeFixture(
      { ...utilityChoice('electric') },
      { x: 70, y: 10 },
      {
        level: F1,
        objects: levelModelObjects(objects, F1),
        newId: idSeq(4),
        status: 'new',
      },
    );
    return applyChanges(objects, [change!]);
  };

  it('an electric point placed on the microwave serves it; moving the microwave lists it to move', () => {
    const before = reload(withPoint());
    const point = before.find(
      (o): o is UtilityPointObject => o.id === POINT && o.type === 'utility_point',
    )!;
    expect(linkedFixture(point, before)?.id).toBe(MW);
    const after = before.map((o) =>
      o.id === MW && o.type === 'fixture'
        ? { ...o, data: { ...o.data, geometry: { ...o.data.geometry, center: { x: 108, y: 13 } } } }
        : o,
    );
    expect(utilitiesToMove(before, after)).toEqual([
      { fixtureId: MW, utilities: [{ pointId: POINT, kind: 'electric', distance: 23 }] },
    ]);
  });

  it('Mirror turns a microwave facing right to face left as one undo step, keeping Mount and Connection', () => {
    // Placed facing right its axis is (0, 1) (fixture-geometry FACING_AXES); its box is x 52 to 68, middle x 60, so
    // Mirror keeps its centre and turns it to face left, axis (0, -1).
    const change = placeFixture(
      { ...fixtureChoice('microwave'), facing: 'right' } as ReturnType<typeof fixtureChoice>,
      { x: 60, y: 13 },
      {
        level: F1,
        objects: levelModelObjects(baseObjects(), F1),
        newId: idSeq(1),
        status: 'new',
      },
    );
    const store = createModelStore({
      objects: applyChanges(baseObjects() as Map<string, ObjectValue>, [change!]),
    });
    expect(microwaveOvenOf(store.getState().objects, MW)!.data.geometry.axis).toEqual({
      x: 0,
      y: 1,
    });
    const r = mirrorChanges({
      objects: store.getState().objects,
      level: F1,
      ids: [MW],
      newId: idSeq(300),
      highs: store.getState().numberHighs,
    });
    expect(r.ok).toBe(true);
    if (r.ok) store.applyEdit(r.changes);
    const o = microwaveOvenOf(store.getState().objects, MW)!;
    expect(o.data.geometry.center).toEqual({ x: 60, y: 13 });
    expect(o.data.geometry.axis).toEqual({ x: 0, y: -1 });
    expect(o.data.attributes).toMatchObject({ mount: 'over_range', connection: 'cord' });
    store.undo();
    expect(microwaveOvenOf(store.getState().objects, MW)!.data.geometry.axis).toEqual({
      x: 0,
      y: 1,
    });
  });

  it('Delete removes the microwave and the wall oven; the point stays and reads as no appliance; undo brings them back', () => {
    const store = createModelStore({ objects: withPoint() });
    store.applyEdit(deleteChanges(store.getState().objects, F1, [MW, WO], idSeq(200)));
    expect(store.getState().objects.has(MW)).toBe(false);
    expect(store.getState().objects.has(WO)).toBe(false);
    const models = reload(store.getState().objects as Map<string, ObjectValue>);
    const point = models.find(
      (o): o is UtilityPointObject => o.id === POINT && o.type === 'utility_point',
    )!;
    expect(point.data.attributes.servesObjectId).toBe(MW);
    expect(linkedFixture(point, models)).toBeNull();
    store.undo();
    expect(store.getState().objects.has(MW)).toBe(true);
    expect(store.getState().objects.has(WO)).toBe(true);
  });
});
