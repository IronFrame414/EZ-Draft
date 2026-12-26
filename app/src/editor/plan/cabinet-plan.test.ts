// EZD-3039 (AC-EZD-3039-1, -3, -4; spec additions 2026-12-19-model-2-5d-build-spec.md "Generated views > Working
// plan"): the sample kitchen's hosted cabinets on the Plan. Wall cabinets draw dashed with the demo dash (4 1/2" on,
// 3" off, DEMO_DASH_IN), so an 18" edge is 3 dashes ([0, 4 1/2], [7 1/2, 12], [15, 18]), a 12" edge 2, a 24" edge 4
// and a 36" edge 5. The layer eyes are the EZD-3036 layer setting; a click is the pick index the selection uses.
import { modelLayerOf, sampleKitchenModel, type StoredObject } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { createLayerSetting, type LayerPhase } from '../layers/layer-setting';
import { createModelLayerState } from '../layers/model-layer-state';
import { createPickIndex } from '../selection/pick-index';
import { buildPlanBatches, planDrawingList } from './batches';

const kitchen = sampleKitchenModel();
const D = 169.5;
const toObjects = (list: readonly StoredObject[]) =>
  new Map<string, ObjectValue>(
    list.map((o) => [
      o.id,
      { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> },
    ]),
  );
const objects = toObjects(kitchen);
const floorId = kitchen.find((o) => o.type === 'floor')!.id;
const attrs = (o: StoredObject) =>
  (o.data as { attributes?: Record<string, unknown> }).attributes ?? {};
const byCode = (code: string) =>
  kitchen.filter((o) => o.type === 'cabinet_box' && attrs(o).code === code).map((o) => o.id);
const CROSSED = ['T2484', 'RNG30', 'DW24', 'REF36'];

function setting() {
  const phase: LayerPhase = { version: () => 0, subscribe: () => () => {} };
  const layers = createLayerSetting(phase);
  const model = createModelLayerState();
  layers.attachModelLayers(model, () => objects);
  return { layers, model };
}

describe('EZD-3039 AC-EZD-3039-1 the Plan draws the hosted cabinets', () => {
  it('base, wall and tall cabinets and the appliance spaces are in the plan drawing list', () => {
    const items = planDrawingList(objects, {}, null, floorId)!.items;
    const ids = new Set(items.map((i) => i.objectId));
    for (const code of ['B18', 'SB36', 'W1830', 'W3615', ...CROSSED])
      for (const id of byCode(code)) expect(ids.has(id), code).toBe(true);
  });

  it('the wall cabinets are cut into dashes in their own batch, in the new phase colour', () => {
    const batches = buildPlanBatches(planDrawingList(objects, {}, null, floorId));
    const dashed = batches.find((b) => b.key === 'new:segments:hidden')!;
    // Three W1830 (10 dashes each), one W2430 (12) and one W3615 (14): 56 dashes, 112 vertices.
    expect(dashed.positions.length / 3).toBe(112);
    const beyond = batches.find((b) => b.key === 'new:segments:beyond')!;
    const cobalt = beyond.color;
    expect(dashed.color).toEqual(cobalt);
  });
});

describe('EZD-3039 AC-EZD-3039-3 the cabinet layers on the Plan', () => {
  const cabinetIds = (layers: ReturnType<typeof setting>['layers']) => {
    const list = planDrawingList(objects, {}, layers, floorId)!;
    const kept = new Set(kitchen.filter((o) => o.type === 'cabinet_box').map((o) => o.id));
    return list.items.filter((i) => kept.has(i.objectId));
  };

  it('Wall cabinets off removes only the dashed outlines', () => {
    const { layers, model } = setting();
    const all = cabinetIds(layers);
    model.set('wall_cabinets', { visible: false });
    const left = cabinetIds(layers);
    expect(left.some((i) => i.dash === true)).toBe(false);
    expect(left).toEqual(all.filter((i) => i.dash !== true));
  });

  it('Tall cabinets off removes only outlines with an X', () => {
    const { layers, model } = setting();
    const all = cabinetIds(layers);
    model.set('tall_cabinets', { visible: false });
    const left = cabinetIds(layers);
    const leftIds = new Set(left.map((i) => i.objectId));
    const gone = new Set(all.filter((i) => !leftIds.has(i.objectId)).map((i) => i.objectId));
    expect([...gone].sort()).toEqual([...byCode('REF36'), ...byCode('RNG30'), ...byCode('T2484')].sort());
    // Each removed cabinet drew an X: six lines, four edges and two diagonals.
    for (const id of gone) expect(all.filter((i) => i.objectId === id), id).toHaveLength(6);
    expect(left).toEqual(all.filter((i) => !gone.has(i.objectId)));
  });

  it('Walls off leaves every cabinet drawn', () => {
    const { layers, model } = setting();
    const all = cabinetIds(layers);
    model.set('walls', { visible: false });
    expect(cabinetIds(layers)).toEqual(all);
  });
});

describe('EZD-3039 AC-EZD-3039-4 picking a cabinet and a demo cabinet', () => {
  it('a click inside a base cabinet footprint picks that cabinet', () => {
    const index = createPickIndex();
    index.sync(objects, floorId, []);
    // 18" from the north wall face, past the 12"-deep W1830 above: only the first B18 (x 0 to 18) is under it.
    expect(index.pick({ x: 9, y: D - 18 }, 1)[0]).toBe(byCode('B18')[0]);
    // The island's middle box, DB24 (x 61 3/4" to 85 3/4", y 81 3/4" to 105 3/4").
    expect(index.pick({ x: 73.75, y: 93.75 }, 1)[0]).toBe(byCode('DB24')[0]);
  });

  it('a cabinet on a hidden layer does not pick; Walls off leaves it pickable', () => {
    const { layers, model } = setting();
    const index = createPickIndex();
    model.set('walls', { visible: false });
    index.sync(objects, floorId, [], layers.selectable);
    expect(index.pick({ x: 9, y: D - 18 }, 1)[0]).toBe(byCode('B18')[0]);
    model.set('base_cabinets', { visible: false });
    index.sync(objects, floorId, [], layers.selectable);
    expect(index.pick({ x: 9, y: D - 18 }, 1)).not.toContain(byCode('B18')[0]);
  });

  it('a wall move re-places a cabinet hosted on it', () => {
    const index = createPickIndex();
    index.sync(objects, floorId, []);
    const north = kitchen.find(
      (o) => o.type === 'wall' && (o.data as { geometry: { start: { y: number } } }).geometry.start.y === D,
    )!;
    const moved = toObjects(
      kitchen.map((o) => {
        if (o.id !== north.id) return o;
        const d = o.data as { geometry: { start: object; end: object } };
        return {
          ...o,
          data: {
            ...d,
            geometry: { ...d.geometry, start: { x: 0, y: D + 48 }, end: { x: 145.5, y: D + 48 } },
          },
        };
      }),
    );
    index.sync(moved, floorId, [north.id]);
    expect(index.pick({ x: 9, y: D + 48 - 18 }, 1)[0]).toBe(byCode('B18')[0]);
  });

  it('a demo-status cabinet draws in the demo style: dashed, in the demo colour', () => {
    const b18 = byCode('B18')[0]!;
    const demo = toObjects(
      kitchen.map((o) => (o.id === b18 ? { ...o, data: { ...(o.data as object), status: 'demo' } } : o)),
    );
    const stored = kitchen.find((o) => o.id === b18)!;
    expect(modelLayerOf({ ...stored, data: { ...(stored.data as object), status: 'demo' } }, kitchen)).toBe('demo');
    const list = planDrawingList(demo, {}, null, floorId)!;
    const mine = list.items.filter((i) => i.objectId === b18);
    expect(mine).toHaveLength(4);
    expect(mine.every((i) => i.layer === 'demo')).toBe(true);
    const batch = buildPlanBatches({ ...list, items: mine });
    expect(batch.map((b) => b.key)).toEqual(['demo:segments:beyond']);
    // Two 18" edges (3 dashes each) and two 24" edges (4 each): 14 dashes, 28 vertices.
    expect(batch[0]!.positions.length / 3).toBe(28);
    const red = buildPlanBatches(planDrawingList(objects, {}, null, floorId)).find(
      (b) => b.layer === 'demo',
    )!.color;
    expect(batch[0]!.color).toEqual(red);
  });
});
