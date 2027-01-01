// EZD-3132 (AC-EZD-3132-1 to -3): the band edits of a wall face on the session's model store (node environment).
// Expected values: the AC rows (bands added at 36" and 48"; the 36" line dragged past 48" stops at 47"; deleting the 36"
// line leaves the lower zone from the floor to 48" with the selection of the zone above it) and the sample kitchen
// (packages/geometry/src/fixtures/sample-kitchen.ts): the east wall runs from (145 1/2, 0) to (145 1/2, 169 1/2), 96"
// high, with no openings, so a band from a to b inches is 169 1/2 x (b - a) / 144 SF: 0-36 is 42.375, 36-96 is 70.625,
// 36-48 is 14.125 and 48-96 is 56.5.
import { describe, expect, it } from 'vitest';
import { parseStoredObject, type ModelObject } from '@ezdraft/geometry';
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import { faceZones } from '@ezdraft/geometry/walls';
import { createModelStore, type ModelStore } from '../model/model-store';
import { addBand, bandLines, deleteBand, moveBand } from './zone-edit';

const EAST = '5a3d0000-0000-4000-8000-000000000004';
const SEL_A = 'a0000000-0000-4000-8000-0000000000a1';
const SEL_B = 'a0000000-0000-4000-8000-0000000000a2';
const SIDE = 'left' as const;

function parsed(store: Pick<ModelStore, 'getState'>): ModelObject[] {
  const out: ModelObject[] = [];
  for (const [id, v] of store.getState().objects) {
    const r = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
    if (!r.ok) throw new Error(`object ${id} no longer parses`);
    out.push(r.object);
  }
  return out;
}

function kitchen() {
  const store = createModelStore({
    objects: new Map(
      sampleKitchenModel().map((o) => [
        o.id,
        { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> },
      ]),
    ),
  });
  let n = 0;
  const newId = () => `b0000000-0000-4000-8000-00000000000${++n}`;
  const add = (text: string) => {
    const r = addBand(store.getState().objects, EAST, SIDE, text, newId);
    if (r.ok) store.applyEdit([r.change]);
    return r;
  };
  const zones = () =>
    faceZones({ objects: parsed(store) } as never, EAST, SIDE)!.map((z) => ({
      bottom: z.bottom,
      top: z.top,
      sqft: z.netAreaSqFt,
      selectionId: z.selectionId,
    }));
  const lines = () => bandLines(store.getState().objects, EAST, SIDE);
  return { store, add, zones, lines };
}

// Puts a selection on the band `n` (from the floor, 0 first) of the face, as the Material section would.
function choose(store: ModelStore, n: number, selectionId: string) {
  const v = store.getState().objects.get(EAST)!;
  const attrs = v.data.attributes as { faces: { left: { selectionId: string | null }[]; right: unknown[] } };
  const left = attrs.faces.left.map((b, i) => (i === n ? { ...b, selectionId } : b));
  store.applyEdit([{ id: EAST, value: { ...v, data: { ...v.data, attributes: { ...attrs, faces: { ...attrs.faces, left } } } } }]);
}

describe('EZD-3132 band edits on a wall face', () => {
  it('AC-EZD-3132-1: a band at 36" splits the bare face in two, one at 48" makes three, each add one undo step', () => {
    const k = kitchen();
    expect(k.zones()).toHaveLength(1);
    const before = k.store.getState().past.length;
    expect(k.add(`3'`).ok).toBe(true);
    expect(k.store.getState().past.length).toBe(before + 1);
    expect(k.zones()).toEqual([
      { bottom: 0, top: 36, sqft: 42.375, selectionId: null },
      { bottom: 36, top: 96, sqft: 70.625, selectionId: null },
    ]);
    expect(k.add(`4'`).ok).toBe(true);
    expect(k.store.getState().past.length).toBe(before + 2);
    expect(k.zones()).toEqual([
      { bottom: 0, top: 36, sqft: 42.375, selectionId: null },
      { bottom: 36, top: 48, sqft: 14.125, selectionId: null },
      { bottom: 48, top: 96, sqft: 56.5, selectionId: null },
    ]);
    k.store.undo();
    expect(k.zones().map((z) => z.top)).toEqual([36, 96]);
    k.store.undo();
    expect(k.zones()).toHaveLength(1);
  });

  it('a split zone keeps its selection on both sides of the new line', () => {
    const k = kitchen();
    k.add('36');
    choose(k.store, 1, SEL_B);
    k.add(`4' 0"`);
    expect(k.zones().map((z) => [z.top, z.selectionId])).toEqual([
      [36, null],
      [48, SEL_B],
      [96, SEL_B],
    ]);
  });

  it('AC-EZD-3132-2: the 36" line moves in whole inches, stops at 47" under the 48" line, and undo restores 36"', () => {
    const k = kitchen();
    k.add('36');
    k.add('48');
    const line = k.lines()[0]!;
    expect(line).toMatchObject({ top: 36, min: 1, max: 47 });
    const objects = k.store.getState().objects;
    expect(moveBand(objects, EAST, SIDE, line.bandId, 40.4)).not.toBeNull();
    const at = (top: number) => {
      const c = moveBand(objects, EAST, SIDE, line.bandId, top)!;
      return (c.value!.data.attributes as { faces: { left: { top: number | null }[] } }).faces.left[0]!.top;
    };
    expect(at(40.4)).toBe(40);
    expect(at(40.6)).toBe(41);
    expect(at(60)).toBe(47);
    expect(at(-10)).toBe(1);
    const before = k.store.getState().past.length;
    k.store.applyEdit([moveBand(objects, EAST, SIDE, line.bandId, 60)!]);
    expect(k.store.getState().past.length).toBe(before + 1);
    expect(k.zones().map((z) => z.top)).toEqual([47, 48, 96]);
    k.store.undo();
    expect(k.zones().map((z) => z.top)).toEqual([36, 48, 96]);
    // The top line stops 1" under the wall's top.
    const upper = k.lines()[1]!;
    expect(upper).toMatchObject({ top: 48, min: 37, max: 95 });
    // A move to where it is changes nothing.
    expect(moveBand(k.store.getState().objects, EAST, SIDE, line.bandId, 36.2)).toBeNull();
  });

  it('AC-EZD-3132-3: deleting the 36" line leaves two zones, the lower from the floor to 48" with the selection above', () => {
    const k = kitchen();
    k.add('36');
    k.add('48');
    choose(k.store, 0, SEL_A);
    choose(k.store, 1, SEL_B);
    const line = k.lines()[0]!;
    const before = k.store.getState().past.length;
    k.store.applyEdit([deleteBand(k.store.getState().objects, EAST, SIDE, line.bandId)!]);
    expect(k.store.getState().past.length).toBe(before + 1);
    expect(k.zones()).toEqual([
      { bottom: 0, top: 48, sqft: (169.5 * 48) / 144, selectionId: SEL_B },
      { bottom: 48, top: 96, sqft: 56.5, selectionId: null },
    ]);
    // Deleting the last line leaves one zone of the whole face, still a valid wall.
    k.store.applyEdit([deleteBand(k.store.getState().objects, EAST, SIDE, k.lines()[0]!.bandId)!]);
    expect(k.zones()).toEqual([{ bottom: 0, top: 96, sqft: 113, selectionId: null }]);
    expect(k.lines()).toEqual([]);
  });

  it('AC-EZD-3132-3: a height that is not feet and inches, or not between the floor and the wall top, is refused', () => {
    const k = kitchen();
    const before = k.store.getState().past.length;
    expect(k.add('three feet')).toEqual({ ok: false, message: 'office.elevation_view.zones.height_format' });
    expect(k.add('')).toEqual({ ok: false, message: 'office.elevation_view.zones.height_format' });
    expect(k.add('0')).toEqual({ ok: false, message: 'office.elevation_view.zones.height_range' });
    expect(k.add(`8'`)).toEqual({ ok: false, message: 'office.elevation_view.zones.height_range' });
    expect(k.add(`9' 2"`)).toEqual({ ok: false, message: 'office.elevation_view.zones.height_range' });
    expect(k.store.getState().past.length).toBe(before);
    k.add('36');
    expect(k.add(`3'`)).toEqual({ ok: false, message: 'office.elevation_view.zones.height_taken' });
    expect(k.add(`7' 11 1/2"`).ok).toBe(true);
    expect(k.zones().map((z) => z.top)).toEqual([36, 95.5, 96]);
  });
});
