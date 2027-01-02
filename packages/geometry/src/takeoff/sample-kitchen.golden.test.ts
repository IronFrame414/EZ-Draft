// EZD-3114 golden test (2.5D build spec "Acceptance tests > Sample model" and "Expected results"; audit decision row 1
// "Keep inside-face": the sample kitchen is entered as 145 1/2" x 169 1/2" inside and its eight expected numbers are
// unchanged; AC-EZD-3114-1 to -4; vault/build/assumptions/EZD-3114.md). A locked test once merged (CLAUDE.md rule 3):
// if one of these fails, fix the takeoff code, never the number. Every expected number is a literal from the spec's
// table, worked by hand in the comments below, never taken from running the code.
//
// The model (EZD-3001 fixture): inside faces 145 1/2" x 169 1/2", walls 4 1/2" thick and 96" high; the south wall's
// west 90" is demo. Door 32" x 80" on the west wall, window 36" x 42". North run B18, RNG30, B18, DW24, SB36, B18; east
// wall REF36 (36 x 30) and T2484; island B24, DB24, B24.
//
// 1. Inside dimensions: 145 1/2" = 12 x 12 + 1 1/2 = 12' 1 1/2"; 169 1/2" = 14 x 12 + 1 1/2 = 14' 1 1/2".
// 2. Floor area: 145.5 x 169.5 = 24,662.25 sq in / 144 = 171.27 -> 171.3 SF.
// 3. Flooring less cabinets: footprints north 18x24 432 + RNG30 30x26 780 + 432 + DW24 576 + SB36 864 + 432 = 3,516;
//    east REF36 36x30 1,080 + T2484 24x24 576 = 1,656; island 3 x 576 = 1,728; total 6,900 sq in / 144 = 47.92 ->
//    47.9 SF; 171.3 - 47.9 = 123.4 SF.
// 4. Wall area, gross (demo excluded): inside perimeter 2 x (145.5 + 169.5) = 630" - 90" demo = 540" x 96" = 51,840
//    sq in / 144 = 360.0 SF.
// 5. Openings: door 32 x 80 = 2,560 + window 36 x 42 = 1,512 = 4,072 sq in / 144 = 28.28 -> 28.3 SF.
// 6. Drywall and paint, net: 51,840 - 4,072 = 47,768 sq in / 144 = 331.72 -> 331.7 SF.
// 7. Countertop length: north counter-bearing boxes B18, B18, DW24, SB36, B18 = 18 + 18 + 24 + 36 + 18 = 114" (the
//    range and the tall and refrigerator boxes bear none) + island 24 + 24 + 24 = 72" = 186" / 12 = 15.5 LF.
// 8. Base trim: 630" - 90" demo - 32" door - north floor zone (18 + 30 + 18 + 24 + 36 + 18 = 144") - east REF36 and
//    T2484 (36 + 24 = 60") = 304" / 12 = 25.33 -> 25.3 LF.
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import { formatLength } from '../length';
import { parseStoredObject, type ModelObject, type StoredObject } from '../schema';
import { wallInsideLength } from '../walls/frame';
import { takeoff, type TakeoffAllSettings, type TakeoffAnyLine } from './index';

// Default settings: nothing entered in Defaults, so every waste and pattern is blank and the formulas table's numbers
// stand in (tile box 10 SF, 4x8 sheet 32 SF, 2 coats, 350 SF per gallon, wire slack 15%); every optional setting is
// left to the takeoff's own default. None of the eight numbers carries waste.
const DEFAULT_SETTINGS: TakeoffAllSettings = {
  waste: { tile: null, drywall: null, paint: null, trim: null },
  pattern: { straight: null, diagonal: null, herringbone: null },
  tileBoxSqFt: 10,
  drywallSheetSqFt: 32,
  paintCoats: 2,
  paintSqFtPerGallon: 350,
  countertopWaste: null,
  wireSlack: 15,
};

const deepFreeze = <T>(v: T): T => {
  if (typeof v === 'object' && v !== null && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const x of Object.values(v)) deepFreeze(x);
  }
  return v;
};

function load(): { stored: StoredObject[]; objects: ModelObject[] } {
  const stored = sampleKitchenModel();
  const objects = stored.map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`sample kitchen object ${o.id} (${o.type}) does not parse`);
    return deepFreeze(r.object);
  });
  return { stored, objects };
}

function run() {
  const { objects } = load();
  const rooms = objects.filter((o) => o.type === 'room');
  expect(rooms).toHaveLength(1);
  const room = rooms[0]!;
  const lines = takeoff(objects, DEFAULT_SETTINGS, { scope: 'all' });
  // The room's total for the item: the sum of its lines in the room (a later ticket may split a total into pieces),
  // to the nearest 0.1 as every line is. A doubled line still shows, as the sum comes out too high.
  const qty = (item: TakeoffAnyLine['item'], unit: 'SF' | 'LF'): number => {
    const found = lines.filter((l) => l.item === item && l.roomId === room.id);
    expect(found.length, item).toBeGreaterThan(0);
    for (const l of found) expect('unit' in l ? l.unit : undefined, item).toBe(unit);
    const sum = found.reduce((t, l) => t + (l as { qty: number }).qty, 0);
    return Math.round(sum * 10) / 10;
  };
  return { objects, room, qty };
}

describe('EZD-3114 golden: the sample kitchen', () => {
  it('AC-EZD-3114-1: inside dimensions 145 1/2" x 169 1/2", shown as 12\' 1 1/2" x 14\' 1 1/2"', () => {
    const { objects, room } = run();
    if (room.type !== 'room') throw new Error('not a room');
    const xs = room.data.geometry.boundary.map((p) => p.x);
    const ys = room.data.geometry.boundary.map((p) => p.y);
    const width = Math.max(...xs) - Math.min(...xs);
    const depth = Math.max(...ys) - Math.min(...ys);
    expect(width).toBe(145.5);
    expect(depth).toBe(169.5);
    expect(formatLength(width, 16)).toBe(`12' 1 1/2"`);
    expect(formatLength(depth, 16)).toBe(`14' 1 1/2"`);
    // The walls' inside faces measure the same: the north wall 145 1/2", the east and west walls 169 1/2".
    const walls = objects.filter((o) => o.type === 'wall');
    const long = walls
      .map((w) => wallInsideLength(w, undefined, walls))
      .filter((l) => l > 100)
      .sort((a, b) => a - b);
    expect(long).toEqual([145.5, 169.5, 169.5]);
  });

  it('AC-EZD-3114-2: floor 171.3, flooring 123.4, gross wall 360.0, openings 28.3, net drywall and paint 331.7 SF', () => {
    const { qty } = run();
    expect(qty('floor_area', 'SF')).toBe(171.3);
    expect(qty('flooring', 'SF')).toBe(123.4);
    expect(qty('wall_gross', 'SF')).toBe(360.0);
    expect(qty('openings', 'SF')).toBe(28.3);
    expect(qty('wall_net', 'SF')).toBe(331.7);
  });

  it('AC-EZD-3114-3: countertop length 15.5 LF and base trim 25.3 LF', () => {
    const { qty } = run();
    expect(qty('countertop_length', 'LF')).toBe(15.5);
    expect(qty('base_trim', 'LF')).toBe(25.3);
  });

  it('AC-EZD-3114-4: the takeoff in the all scope leaves the fixture unchanged', () => {
    const { stored, objects } = load();
    const before = structuredClone(stored);
    expect(takeoff(objects, DEFAULT_SETTINGS, { scope: 'all' }).length).toBeGreaterThan(0);
    expect(stored).toEqual(before);
    // A fresh fixture is the same model: the run did not change what the fixture builds.
    expect(sampleKitchenModel()).toEqual(before);
  });
});
