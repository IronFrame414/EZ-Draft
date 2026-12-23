// EZD-3034 (AC-EZD-3034-1 to -4; 2.5D build spec "Model data > Catalog item" "Items it creates on other sheets (a
// dishwasher adds a dedicated circuit and a supply and drain)", "Model data > Device and fixture" sourceCabinetId; audit
// decision row "Spec Q8"): the dishwasher card dropped on the board's back wall (test-utils/board-run.ts: the wall runs
// (0,0) to (117 1/2,0), its room face the stored line, the room +y), through the editor's store: one edit places the
// dishwasher, its dedicated receptacle on that wall at the dishwasher's offset and 48" (the spec's dedicated receptacle
// default), its dedicated circuit on the panel, and its water and drain points on the wall face behind it, each naming
// the dishwasher in sourceCabinetId. Delete takes all four with it in one step; Undo brings all five back. A move 24"
// along the wall moves the receptacle, supply and drain 24". The dishwasher's catalog data is the seed's (EZD-3033):
// creates circuit, water_supply, drain; 1200 VA at 120 V, dedicated.
import {
  CURRENT_SCHEMA_VERSION,
  NO_NUMBERS,
  moveSelection,
  type ModelObject,
} from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { modelObjects } from '../cabinets/cabinet-view';
import { boardModel, CAB_FLOOR, CAB_WALL } from '../cabinets/test-utils/board-run';
import {
  placeCatalogItem,
  readCatalogDrag,
  catalogDragText,
  type CatalogDrag,
} from '../catalog/catalog-place';
import { dropCatalogItem } from '../catalog/catalog-drop';
import type { CatalogDropTarget } from '../catalog/drop-target';
import { createModelStore } from '../model/model-store';
import type { Objects } from '../model/patches';
import { moveEditChanges } from '../tools/model-changes';
import { deleteChanges } from './edit-changes';

const ITEM = 'a0000000-0000-4000-8000-000000003034';
const PANEL = 'd0000000-0000-4000-8000-000000003034';

const DISHWASHER: CatalogDrag = {
  id: ITEM,
  category: 'appliances',
  subcategory: 'dishwasher',
  width: 24,
  depth: 24,
  height: 34.5,
  name: 'Dishwasher',
  creates: [{ kind: 'circuit' }, { kind: 'water_supply' }, { kind: 'drain' }],
  electrical: { va: 1200, volts: 120, dedicated: true },
};

function model(withPanel: boolean): Objects {
  const objects = new Map(boardModel());
  if (withPanel)
    objects.set(PANEL, {
      type: 'panel',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: {
        geometry: { point: { x: 0, y: -40 } },
        status: 'existing',
        level: CAB_FLOOR,
        attributes: {
          name: 'Panel A',
          parentPanel: null,
          serviceSize: 200,
          mainBreaker: 200,
          spaces: 20,
        },
      },
    });
  return objects;
}

function ids() {
  let n = 0;
  return () => `e0000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
}

type Attrs = Record<string, unknown>;
const attrs = (objects: Objects, id: string) =>
  (objects.get(id)?.data as { attributes: Attrs }).attributes;
const createdOf = (objects: Objects, source: string) =>
  [...objects].filter(
    ([, v]) => (v.data as { attributes?: Attrs }).attributes?.sourceCabinetId === source,
  );

function place(withPanel: boolean, drag: CatalogDrag = DISHWASHER) {
  const store = createModelStore({ objects: model(withPanel) });
  const newId = ids();
  // The drag goes through its text, as a card drag does.
  const read = readCatalogDrag(catalogDragText(drag)!)!;
  const placed = placeCatalogItem(
    read,
    { x: 60, y: 14 },
    {
      objects: modelObjects(store.getState().objects),
      level: CAB_FLOOR,
      status: 'new',
      newId,
      pixelsPerInch: 2,
      highs: NO_NUMBERS,
    },
  )!;
  const before = store.getState().past.length;
  store.applyEdit(placed.changes);
  expect(store.getState().past.length).toBe(before + 1);
  return { store, id: placed.id, newId };
}

describe('EZD-3034 placing an appliance creates its items', () => {
  it('AC-EZD-3034-1: the dishwasher with a panel adds a dedicated receptacle, a dedicated circuit, a water and a drain point in one undo step', () => {
    const { store, id } = place(true);
    const objects = store.getState().objects;
    expect(objects.get(id)?.type).toBe('fixture');
    const created = createdOf(objects, id);
    expect(created.map(([, v]) => v.type).sort()).toEqual([
      'circuit',
      'device',
      'utility_point',
      'utility_point',
    ]);
    const [circuitId, circuit] = created.find(([, v]) => v.type === 'circuit')!;
    expect((circuit.data as { attributes: Attrs }).attributes).toMatchObject({
      panel: PANEL,
      dedicated: true,
    });
    const [, device] = created.find(([, v]) => v.type === 'device')!;
    const center = (objects.get(id)!.data as { geometry: { center: { x: number; y: number } } })
      .geometry.center;
    const d = device.data as { geometry: { host: Attrs }; attributes: Attrs };
    expect(d.attributes).toMatchObject({ kind: 'receptacle_dedicated', circuit: circuitId });
    expect(d.geometry.host).toEqual({
      kind: 'wall',
      wallId: CAB_WALL,
      side: 'left',
      offset: center.x,
      height: 48,
    });
    const points = created
      .filter(([, v]) => v.type === 'utility_point')
      .map(
        ([, v]) =>
          v.data as {
            geometry: { point: { x: number; y: number } };
            attributes: Attrs;
          },
      );
    expect(points.map((p) => p.attributes.kind).sort()).toEqual(['drain', 'water']);
    for (const p of points) expect(p.geometry.point).toEqual({ x: center.x, y: 0 });
    store.undo();
    expect(store.getState().objects.has(id)).toBe(false);
    expect(createdOf(store.getState().objects, id)).toEqual([]);
  });

  it('AC-EZD-3034-3: with no panel the dishwasher adds the receptacle, supply and drain and no circuit', () => {
    const { store, id } = place(false);
    const created = createdOf(store.getState().objects, id);
    expect(created.map(([, v]) => v.type).sort()).toEqual([
      'device',
      'utility_point',
      'utility_point',
    ]);
    const [, device] = created.find(([, v]) => v.type === 'device')!;
    expect((device.data as { attributes: Attrs }).attributes.circuit ?? null).toBeNull();
  });

  it('AC-EZD-3034-3: the refrigerator adds a dedicated receptacle and an ice maker box at 12" to centre', () => {
    const { store, id } = place(false, {
      ...DISHWASHER,
      subcategory: 'refrigerator',
      width: 36,
      depth: 30,
      name: 'Refrigerator',
      creates: [{ kind: 'circuit' }, { kind: 'ice_maker_box' }],
      electrical: { va: 780, volts: 120, dedicated: true },
    });
    const created = createdOf(store.getState().objects, id).map(
      ([, v]) => v.data as { geometry: { host: Attrs }; attributes: Attrs },
    );
    expect(created.map((c) => c.attributes.kind)).toEqual([
      'receptacle_dedicated',
      'ice_maker_box',
    ]);
    expect(created[1]!.geometry.host).toMatchObject({ kind: 'wall', wallId: CAB_WALL, height: 12 });
  });

  it('the seeded gas range (sub-category range_gas) places as a range and adds its circuit, receptacle and gas point', () => {
    const { store, id } = place(true, {
      ...DISHWASHER,
      subcategory: 'range_gas',
      width: 30,
      depth: 26,
      name: 'Range, gas',
      creates: [{ kind: 'circuit' }, { kind: 'gas' }],
      electrical: null,
    });
    const objects = store.getState().objects;
    expect((objects.get(id)!.data as { attributes: Attrs }).attributes.kind).toBe('range');
    const created = createdOf(objects, id);
    expect(created.map(([, v]) => v.type).sort()).toEqual(['circuit', 'device', 'utility_point']);
    const [, gas] = created.find(([, v]) => v.type === 'utility_point')!;
    expect((gas.data as { attributes: Attrs }).attributes.kind).toBe('gas');
  });

  it('the project Defaults set the created receptacle height at the drop', () => {
    const store = createModelStore({ objects: model(false) });
    const t: CatalogDropTarget = {
      store,
      handle: { screenToModel: (p) => ({ x: p.x / 2, y: p.y / 2 }), getPixelsPerInch: () => 2 },
      chosenFloor: () => CAB_FLOOR,
      newStatus: () => 'new',
      newId: ids(),
      select: () => {},
      onMessage: () => {},
      defaults: () => ({ mounting_dedicated_receptacle: 24 }),
    };
    const id = dropCatalogItem(t, catalogDragText(DISHWASHER)!, { x: 120, y: 28 })!;
    const [, device] = createdOf(store.getState().objects, id).find(
      ([, v]) => v.type === 'device',
    )!;
    expect((device.data as { geometry: { host: Attrs } }).geometry.host).toMatchObject({
      height: 24,
    });
  });

  it('an item with no creates list places only itself', () => {
    const { store, id } = place(true, { ...DISHWASHER, creates: null });
    expect(createdOf(store.getState().objects, id)).toEqual([]);
  });
});

describe('EZD-3034 deleting and moving an appliance', () => {
  it('AC-EZD-3034-2: Delete removes all four created objects in the same step; Undo restores all five', () => {
    const { store, id, newId } = place(true);
    const kept = createdOf(store.getState().objects, id).map(([k]) => k);
    expect(kept).toHaveLength(4);
    const changes = deleteChanges(store.getState().objects, CAB_FLOOR, [id], newId);
    const before = store.getState().past.length;
    store.applyEdit(changes);
    expect(store.getState().past.length).toBe(before + 1);
    const after = store.getState().objects;
    for (const k of [id, ...kept]) expect(after.has(k)).toBe(false);
    store.undo();
    for (const k of [id, ...kept]) expect(store.getState().objects.has(k)).toBe(true);
  });

  it('a created item deleted by hand stays deleted: deleting it removes only it, and later edits never make it again', () => {
    const { store, id, newId } = place(true);
    const objects = store.getState().objects;
    const [water] = createdOf(objects, id).find(
      ([, v]) =>
        v.type === 'utility_point' && (v.data as { attributes: Attrs }).attributes.kind === 'water',
    )!;
    const changes = deleteChanges(objects, CAB_FLOOR, [water], newId);
    expect(changes.filter((c) => c.value === null).map((c) => c.id)).toEqual([water]);
    store.applyEdit(changes);
    const moved = moveEditChanges(
      store.getState().objects,
      CAB_FLOOR,
      movedFixture(store.getState().objects, id, 24),
      newId,
      NO_NUMBERS,
    );
    store.applyEdit(moved);
    expect(store.getState().objects.has(water)).toBe(false);
    expect(createdOf(store.getState().objects, id)).toHaveLength(3);
  });

  it('AC-EZD-3034-4: moving the dishwasher 24" along its wall moves its receptacle, supply and drain 24" the same way', () => {
    const { store, id, newId } = place(true);
    const before = store.getState().objects;
    const center = (before.get(id)!.data as { geometry: { center: { x: number; y: number } } })
      .geometry.center;
    const changes = moveEditChanges(
      before,
      CAB_FLOOR,
      movedFixture(before, id, 24),
      newId,
      NO_NUMBERS,
    );
    store.applyEdit(changes);
    const after = store.getState().objects;
    const created = createdOf(after, id);
    const device = created.find(([, v]) => v.type === 'device')![1].data as {
      geometry: { host: Attrs };
    };
    expect(device.geometry.host).toMatchObject({
      wallId: CAB_WALL,
      offset: center.x + 24,
      height: 48,
    });
    const points = created.filter(([, v]) => v.type === 'utility_point');
    expect(points).toHaveLength(2);
    for (const [, p] of points)
      expect((p.data as { geometry: { point: { x: number; y: number } } }).geometry.point).toEqual({
        x: center.x + 24,
        y: 0,
      });
    const circuit = created.find(([, v]) => v.type === 'circuit')!;
    expect(circuit[1]).toBe(before.get(circuit[0]));
  });
});

// The fixture after a move of `dx` along +x (the wall's direction).
function movedFixture(objects: Objects, id: string, dx: number): ModelObject[] {
  const r = moveSelection(modelObjects(objects), [id], { x: dx, y: 0 });
  if (!r.ok) throw new Error('move refused');
  return r.changed;
}
