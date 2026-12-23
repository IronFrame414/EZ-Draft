// EZD-3121 AC-EZD-3121-2 and -3 (2.5D build spec "Surfaces that take a selection"; "Model data > Cabinet" counter
// "From the catalog"; rule 6 "The counter runs over every cabinet whose catalog item has a counter"; audit "demo hidden
// by default; neutral material when nothing is selected"). Expected entries are counted by hand from the sample
// kitchen (fixtures/sample-kitchen.ts): one room; 16 boxes (north 6 base + 4 upper, east REF36, W3615 and T2484,
// island 3); counter runs: the north base row B18 | RNG30 (no counter, a range break) | B18 DW24 SB36 B18, so two,
// REF36 (appliance, tall) and T2484 (tall) carry none, and the island B24 DB24 B24 makes one: three in all. The four
// recessed lights are lights, listed with a body slot each.
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import {
  parseModelDocument,
  withMaterialSlot,
  type ModelDocument,
  type ModelObject,
  type StoredObject,
} from '../schema';
import { surfaceSlots, type SurfaceSlot } from './surface-slots';

const SEL = '7e1d0c3b-2a4f-4b6e-9d8c-0f1e2a3b4c5d';
const ITEM = '3c9b8a71-6d5e-4f30-a2b1-c0d9e8f7a6b5';

function doc(stored: StoredObject[] = sampleKitchenModel()): ModelDocument {
  const r = parseModelDocument({ objects: stored });
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.document;
}
const of = <T extends ModelObject['type']>(d: ModelDocument, t: T) =>
  d.objects.filter((o): o is Extract<ModelObject, { type: T }> => o.type === t);
const boxByCode = (d: ModelDocument, code: string) =>
  of(d, 'cabinet_box').filter((b) => b.data.attributes.code === code);
const key = (s: SurfaceSlot) => `${s.objectId}|${s.slot}|${s.partId ?? ''}`;

describe('EZD-3121 AC-EZD-3121-2 surfaceSlots on the sample kitchen', () => {
  const d = doc();
  const slots = surfaceSlots(d);

  it('lists each surface exactly once', () => {
    expect(new Set(slots.map(key)).size).toBe(slots.length);
  });

  it('the room: one floor, one ceiling and three trim slots', () => {
    const [room] = of(d, 'room');
    const mine = slots.filter((s) => s.objectId === room!.id);
    expect(mine.map((s) => s.slot)).toEqual(['floor', 'ceiling', 'trim_base', 'trim_casing', 'trim_crown']);
    expect(mine.every((s) => s.objectType === 'room')).toBe(true);
  });

  it('box, fronts, end panels and hardware for each of its 16 cabinets', () => {
    const boxes = of(d, 'cabinet_box');
    expect(boxes).toHaveLength(16);
    for (const b of boxes)
      expect(slots.filter((s) => s.objectId === b.id).map((s) => s.slot)).toEqual([
        'box',
        'fronts',
        'end_panels',
        'hardware',
      ]);
  });

  it('a counter slot for each of the three counter runs, held on the cabinet run', () => {
    const counters = slots.filter((s) => s.slot === 'counter');
    expect(counters).toHaveLength(3);
    const runs = new Map(of(d, 'cabinet_run').map((r) => [r.id, r.data.attributes.name]));
    expect(counters.map((c) => runs.get(c.objectId))).toEqual(['North wall', 'North wall', 'Island']);
    const [b18a, b18b] = boxByCode(d, 'B18');
    const [b24] = boxByCode(d, 'B24');
    expect(counters.map((c) => c.partId)).toEqual([b18a!.id, b18b!.id, b24!.id]);
  });

  it('the lights take a body slot each, and nothing else is listed', () => {
    const lights = slots.filter((s) => s.objectType === 'device');
    expect(lights).toHaveLength(4);
    expect(lights.every((s) => s.slot === 'body')).toBe(true);
    // 5 room + 16 x 4 box + 3 counter + 4 light.
    expect(slots).toHaveLength(5 + 64 + 3 + 4);
  });

  it('leaves demo objects out', () => {
    const stored = sampleKitchenModel();
    const target = stored.find(
      (o) => o.type === 'cabinet_box' && (o.data as { attributes: { code: string } }).attributes.code === 'T2484',
    )!;
    (target.data as { status: string }).status = 'demo';
    const room = stored.find((o) => o.type === 'room')!;
    (room.data as { status: string }).status = 'demo';
    const out = surfaceSlots(doc(stored));
    expect(out.some((s) => s.objectId === target.id || s.objectId === room.id)).toBe(false);
    expect(out).toHaveLength(64 - 4 + 3 + 4);
  });
});

describe('EZD-3121 AC-EZD-3121-3 empty slots and the old finish fields', () => {
  const roomOf = (stored: StoredObject[]) => stored.find((o) => o.type === 'room')!;
  const floorOf = (d: ModelDocument) =>
    surfaceSlots(d).find((s) => s.objectType === 'room' && s.slot === 'floor')!;

  it('a slot with no selection reads as empty, the standard neutral material', () => {
    const s = floorOf(doc());
    expect(s).toMatchObject({ selectionId: null, catalogItemId: null, source: 'neutral' });
    expect(surfaceSlots(doc()).every((x) => x.source === 'neutral' && x.selectionId === null)).toBe(true);
  });

  it('a room with the old floorFinishItemId and no floor slot still reports that catalog item', () => {
    const stored = sampleKitchenModel();
    (roomOf(stored).data as { attributes: Record<string, unknown> }).attributes.floorFinishItemId = ITEM;
    expect(floorOf(doc(stored))).toMatchObject({ selectionId: null, catalogItemId: ITEM, source: 'catalog' });
  });

  it('a set slot wins over the old field, and the selection is reported', () => {
    const stored = sampleKitchenModel();
    const room = roomOf(stored);
    (room.data as { attributes: Record<string, unknown> }).attributes.floorFinishItemId = ITEM;
    room.data = withMaterialSlot(room.data as { attributes: object }, 'floor', SEL);
    expect(floorOf(doc(stored))).toMatchObject({ selectionId: SEL, catalogItemId: null, source: 'selection' });
  });
});
