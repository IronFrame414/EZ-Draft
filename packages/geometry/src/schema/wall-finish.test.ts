// EZD-1007 (S07 "Apply finish"; vault/build/assumptions/EZD-1007.md Settled "Walls have no finish field" and its Open
// row replacing the schema step, after EZD-1602's precedent): a wall's `finishItemId` holds the catalog finish of each
// face, left and right walking start to end, a uuid or null; a room's `floorFinishItemId` and `ceilingFinishItemId`
// likewise. All three are optional, absent reads as none, so every stored object stays valid and the version stays
// (migrate.ts rule). The objects are the v7 sample's own wall and room.
import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION } from './migrate';
import { parseStoredObject } from './index';
import v7 from './samples/v7.json';

const ITEM = 'a0000000-0000-4000-8000-000000000107';
type Sample = { id: string; type: string; schema_version: number; data: { attributes: Record<string, unknown> } };
const sample = (type: string): Sample =>
  structuredClone((v7 as unknown as { objects: Sample[] }).objects.find((o) => o.type === type)!);
const withAttrs = (o: Sample, extra: Record<string, unknown>): Sample => ({
  ...o,
  data: { ...o.data, attributes: { ...o.data.attributes, ...extra } },
});

describe('EZD-1007 finish fields on walls and rooms', () => {
  it('the version stays 7', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(9); // EZD-3003: the v8 to v9 step
  });

  it('a wall: no field, both faces null, or a uuid on one face parse, and are kept as given', () => {
    const wall = sample('wall');
    expect(parseStoredObject(wall).ok).toBe(true);
    for (const finish of [
      { left: null, right: null },
      { left: ITEM, right: null },
      { left: null, right: ITEM },
    ]) {
      const r = parseStoredObject(withAttrs(wall, { finishItemId: finish }));
      expect(r.ok).toBe(true);
      if (r.ok) expect((r.object.data as { attributes: Record<string, unknown> }).attributes.finishItemId).toEqual(finish);
    }
  });

  it('a wall: a face that is not a uuid, a missing face or an extra key is refused', () => {
    const wall = sample('wall');
    for (const finish of [{ left: 'paint', right: null }, { left: ITEM }, { left: null, right: null, top: null }, ITEM])
      expect(parseStoredObject(withAttrs(wall, { finishItemId: finish })).ok).toBe(false);
  });

  it('a room: floor and ceiling finish items parse as a uuid, null or absent; not a uuid is refused', () => {
    const room = sample('room');
    expect(parseStoredObject(room).ok).toBe(true);
    for (const value of [ITEM, null]) {
      expect(parseStoredObject(withAttrs(room, { floorFinishItemId: value })).ok).toBe(true);
      expect(parseStoredObject(withAttrs(room, { ceilingFinishItemId: value })).ok).toBe(true);
    }
    expect(parseStoredObject(withAttrs(room, { floorFinishItemId: 'oak' })).ok).toBe(false);
    expect(parseStoredObject(withAttrs(room, { ceilingFinishItemId: 3 })).ok).toBe(false);
  });
});
