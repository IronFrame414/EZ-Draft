// EZD-3121 AC-EZD-3121-3 ("setting or clearing a slot is one undo step that survives save and reload"): a slot set on
// the sample kitchen's room and on one of its boxes through the model store, each one edit; undo puts the object back
// as it was; the saved rows, read back through parseStoredObject, still hold the selection, and surfaceSlots reads it.
import {
  parseStoredObject,
  sampleKitchenModel,
  withMaterialSlot,
  type ModelObject,
  type StoredObject,
} from '@ezdraft/geometry';
import { surfaceSlots } from '@ezdraft/geometry/materials';
import { describe, expect, it } from 'vitest';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { createModelStore } from '../model/model-store';

const SEL = '7e1d0c3b-2a4f-4b6e-9d8c-0f1e2a3b4c5d';

function load(): Map<string, ObjectValue> {
  return new Map(
    sampleKitchenModel().map((o) => [
      o.id,
      { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> },
    ]),
  );
}

function reload(objects: ReadonlyMap<string, ObjectValue>): ModelObject[] {
  const saved = JSON.parse(
    JSON.stringify(
      [...objects].map(([id, v]) => ({ id, type: v.type, schema_version: v.schemaVersion, data: v.data })),
    ),
  ) as StoredObject[];
  return saved.map((s) => {
    const r = parseStoredObject(s);
    expect(r.ok, s.type).toBe(true);
    return (r as { ok: true; object: ModelObject }).object;
  });
}

function slotChange(objects: ReadonlyMap<string, ObjectValue>, id: string, slot: string, selectionId: string | null) {
  const v = objects.get(id)!;
  return { id, value: { ...v, data: withMaterialSlot(v.data as { attributes: object }, slot, selectionId) } };
}

const idOf = (objects: ReadonlyMap<string, ObjectValue>, type: string) =>
  [...objects].find(([, v]) => v.type === type)![0];

describe('EZD-3121 AC-EZD-3121-3 setting or clearing a slot', () => {
  it.each([
    ['room', 'floor'],
    ['cabinet_box', 'fronts'],
  ] as const)('on a %s is one undo step that survives save and reload', (type, slot) => {
    const store = createModelStore({ objects: load() });
    const id = idOf(store.getState().objects, type);
    const before = store.getState().objects.get(id);

    store.applyEdit([slotChange(store.getState().objects, id, slot, SEL)]);
    expect(store.getState().past).toHaveLength(1);
    const back = reload(store.getState().objects);
    expect(surfaceSlots({ objects: back }).find((s) => s.objectId === id && s.slot === slot)).toMatchObject({
      selectionId: SEL,
      source: 'selection',
    });

    store.undo();
    expect(store.getState().objects.get(id)).toEqual(before);
    store.redo();

    // Clearing is one step too; the cleared slot reads empty after reload and the object is as it was stored first.
    store.applyEdit([slotChange(store.getState().objects, id, slot, null)]);
    expect(store.getState().past).toHaveLength(2);
    expect(store.getState().objects.get(id)).toEqual(before);
    const cleared = reload(store.getState().objects);
    expect(surfaceSlots({ objects: cleared }).find((s) => s.objectId === id && s.slot === slot)).toMatchObject({
      selectionId: null,
      source: 'neutral',
    });
    store.undo();
    expect(reload(store.getState().objects).find((o) => o.id === id)!.data).toMatchObject({
      attributes: { materials: { [slot]: { selectionId: SEL } } },
    });
  });
});
