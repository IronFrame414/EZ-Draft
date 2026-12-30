// EZD-3045 · AC-EZD-3045-1 to -4: the cabinets, toe kicks and counters of a wall face's elevation. Expected values
// come from the acceptance criteria, the 2.5D build spec ("Cabinet heights": base box at the wall's base height from 0,
// wall box top at the wall's wall-cabinet top, tall box from 0 at its own height, counter = box top + 1 1/2", toe kick
// 4") and the sample kitchen (fixtures/sample-kitchen.ts): the north wall runs west to east with the room on its right
// face, so its elevation is not mirrored (x = offset): base B18 0-18, RNG30 18-48, B18 48-66, DW24 66-90, SB36 90-126,
// B18 126-144; uppers W1830 0-18, W1830 48-66, W2430 66-90, W1830 126-144, 30" tall under the 84" wall top. The east
// wall runs south to north with the room on its left face, viewed with north on the left, so x is measured from the
// north inside end: REF36 and W3615 at 24 3/4" to 60 3/4", T2484 at 127 3/4" to 151 3/4".
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel, SAMPLE_KITCHEN_PROTOTYPE_OFFSETS } from '../fixtures/sample-kitchen';
import { parseStoredObject, type ModelObject, type StoredObject } from '../schema';
import { faceCabinets, type FaceCabinet } from './face-cabinets';
import { elevationFaces, type ElevationFace } from './faces';

function parsed(stored: readonly StoredObject[]): ModelObject[] {
  return stored.map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${r.issue.issue}`);
    return r.object;
  });
}

type Data = Record<string, unknown> & { attributes: Record<string, unknown> };
const dataOf = (o: StoredObject) => o.data as Data;

// The sample kitchen with `edit` applied to its stored objects first.
function kitchen(edit?: (stored: StoredObject[]) => void): ModelObject[] {
  const stored = sampleKitchenModel();
  edit?.(stored);
  return parsed(stored);
}

type Line = { start: { x: number; y: number }; end: { x: number; y: number } };
// The north wall: the one running west to east along the room's north side (y > 0 at both ends).
const north = (stored: readonly StoredObject[]) =>
  stored.find((o) => {
    const g = dataOf(o).geometry as Line;
    return o.type === 'wall' && g.start.y === g.end.y && g.start.y > 0;
  })!;

// The north wall's base box at `offset`.
const northBaseAt = (stored: readonly StoredObject[], offset: number) => {
  const wallId = north(stored).id;
  return stored.find((o) => {
    const g = dataOf(o).geometry as
      { host?: { kind: string; wallId?: string }; offset?: number } | undefined;
    return (
      o.type === 'cabinet_box' &&
      dataOf(o).attributes.boxType !== 'wall' &&
      g?.host?.wallId === wallId &&
      g.offset === offset
    );
  })!;
};

function faceOf(objects: ModelObject[], wallSide: 'north' | 'east'): ElevationFace {
  const level = objects.find((o) => o.type === 'floor')!.id;
  const walls = objects.filter((o) => o.type === 'wall');
  const wall = walls.find((w) => {
    if (w.type !== 'wall') return false;
    const { start, end } = w.data.geometry;
    return wallSide === 'north'
      ? start.y === end.y && start.y > 0
      : start.x === end.x && start.x > 0;
  })!;
  return elevationFaces(objects, level).find((f) => f.wallId === wall.id)!;
}

const byCode = (cs: readonly FaceCabinet[], code: string) => cs.filter((c) => c.code === code);
const box = (c: FaceCabinet) => ({ x0: c.x0, x1: c.x1, bottom: c.bottom, top: c.top });

describe('AC-EZD-3045-1: the north elevation of the sample kitchen', () => {
  const objects = kitchen();
  const { cabinets, counters } = faceCabinets(objects, faceOf(objects, 'north'));

  it('the first B18 is a box from x 0 to 18, y 0 to 34 1/2", on a 4" toe kick', () => {
    const b18 = byCode(cabinets, 'B18').sort((a, b) => a.x0 - b.x0)[0]!;
    expect(box(b18)).toEqual({ x0: 0, x1: 18, bottom: 0, top: 34.5 });
    expect(b18.toeKick).toBe(4);
    expect(b18.layer).toBe('base_cabinets');
  });

  it('the counter is a slab from 34 1/2" to 36" over x 0 to 18 and x 48 to 144, none over RNG30', () => {
    expect(counters.map((c) => ({ x0: c.x0, x1: c.x1, bottom: c.bottom, top: c.top }))).toEqual([
      { x0: 0, x1: 18, bottom: 34.5, top: 36 },
      { x0: 48, x1: 144, bottom: 34.5, top: 36 },
    ]);
    const rng = byCode(cabinets, 'RNG30')[0]!;
    expect(box(rng)).toEqual({ x0: 18, x1: 48, bottom: 0, top: 34.5 });
    for (const c of counters) expect(c.cabinetIds).not.toContain(rng.objectId);
  });

  it('each W1830 runs from 54" to 84"', () => {
    const w = byCode(cabinets, 'W1830');
    expect(w.map((c) => [c.x0, c.x1])).toEqual([
      [0, 18],
      [48, 66],
      [126, 144],
    ]);
    for (const c of w) {
      expect([c.bottom, c.top]).toEqual([54, 84]);
      expect(c.toeKick).toBe(0);
      expect(c.layer).toBe('wall_cabinets');
    }
  });

  it('appliance spaces draw as an outlined box with their code, no faces and no toe kick', () => {
    for (const code of ['RNG30', 'DW24']) {
      const c = byCode(cabinets, code)[0]!;
      expect(c.group).toBe('appliance');
      expect(c.faces).toEqual([]);
      expect(c.toeKick).toBe(0);
      const text = c.items.filter((i) => i.kind === 'text');
      expect(text).toHaveLength(1);
      expect(text[0]).toMatchObject({ text: code, at: { x: (c.x0 + c.x1) / 2, y: 34.5 / 2 } });
      expect(c.items.filter((i) => i.kind === 'line')).toHaveLength(4);
    }
  });
});

describe('AC-EZD-3045-2: the east elevation of the sample kitchen', () => {
  const objects = kitchen();
  const { cabinets, counters } = faceCabinets(objects, faceOf(objects, 'east'));
  const at = SAMPLE_KITCHEN_PROTOTYPE_OFFSETS;

  it('REF36 has W3615 over it from 69" to 84"', () => {
    const ref = byCode(cabinets, 'REF36')[0]!;
    const w = byCode(cabinets, 'W3615')[0]!;
    expect([ref.x0, ref.x1]).toEqual([at.eastRef36, at.eastRef36 + 36]);
    expect(box(w)).toEqual({ x0: at.eastRef36, x1: at.eastRef36 + 36, bottom: 69, top: 84 });
    expect([ref.bottom, ref.top]).toEqual([0, 70]);
  });

  it('T2484 runs from 0 to 84" on a 4" toe kick, under the Tall cabinets layer', () => {
    const t = byCode(cabinets, 'T2484')[0]!;
    expect(box(t)).toEqual({ x0: at.eastT2484, x1: at.eastT2484 + 24, bottom: 0, top: 84 });
    expect(t.toeKick).toBe(4);
    expect(t.layer).toBe('tall_cabinets');
    // doors_2 over the box above the toe kick: two 12" doors from 4" to 84".
    expect(t.faces).toEqual([
      { kind: 'door', x: at.eastT2484, y: 4, width: 12, height: 80 },
      { kind: 'door', x: at.eastT2484 + 12, y: 4, width: 12, height: 80 },
    ]);
  });

  it('no counter on the east wall (REF36 and T2484 carry none)', () => {
    expect(counters).toEqual([]);
  });
});

describe('AC-EZD-3045-3: door and drawer faces from the face layout', () => {
  const objects = kitchen((stored) => {
    const db = dataOf(northBaseAt(stored, 0)).attributes;
    db.code = 'DB18';
    db.boxType = 'drawer_base';
    db.faceLayout = 'drawers_3';
    db.hingeSide = 'none';
    const door = dataOf(northBaseAt(stored, 48)).attributes;
    door.faceLayout = 'door_1';
  });
  const { cabinets } = faceCabinets(objects, faceOf(objects, 'north'));

  it('a drawer base draws three drawer faces over the box above the toe kick', () => {
    const db = byCode(cabinets, 'DB18')[0]!;
    // 34 1/2" box less the 4" toe kick: 30 1/2" of drawers in three equal faces.
    const h = 30.5 / 3;
    expect(db.faces).toEqual([
      { kind: 'drawer', x: 0, y: 4, width: 18, height: h },
      { kind: 'drawer', x: 0, y: 4 + h, width: 18, height: h },
      { kind: 'drawer', x: 0, y: 4 + 2 * h, width: 18, height: h },
    ]);
  });

  it('a door base draws one door face over the box above the toe kick', () => {
    const door = cabinets.find((c) => c.code === 'B18' && c.x0 === 48)!;
    expect(door.faces).toEqual([{ kind: 'door', x: 48, y: 4, width: 18, height: 30.5 }]);
    // Outline, toe kick and the door: three rectangles of four lines.
    expect(door.items.filter((i) => i.kind === 'line')).toHaveLength(12);
  });

  it('a sink base keeps its false drawer over two doors (6" false drawer at the top)', () => {
    const sb = byCode(cabinets, 'SB36')[0]!;
    expect(sb.faces).toEqual([
      { kind: 'false_drawer', x: 90, y: 28.5, width: 36, height: 6 },
      { kind: 'door', x: 90, y: 4, width: 18, height: 24.5 },
      { kind: 'door', x: 108, y: 4, width: 18, height: 24.5 },
    ]);
  });
});

describe('AC-EZD-3045-4: the north wall base height set to 36"', () => {
  const objects = kitchen((stored) => {
    dataOf(north(stored)).attributes.cabinetHeights = { base: 36, wallTop: 84 };
  });
  const { cabinets, counters } = faceCabinets(objects, faceOf(objects, 'north'));

  it('every base box tops out at 36" and the counter at 37 1/2"', () => {
    const bases = cabinets.filter((c) => c.group === 'base');
    expect(bases.map((c) => c.code)).toEqual(['B18', 'B18', 'SB36', 'B18']);
    for (const c of bases) expect([c.bottom, c.top]).toEqual([0, 36]);
    // DW24 carries the counter, so it stands as a base cabinet too.
    expect(byCode(cabinets, 'DW24')[0]!.top).toBe(36);
    expect(counters.map((c) => [c.x0, c.x1, c.bottom, c.top])).toEqual([
      [0, 18, 36, 37.5],
      [48, 144, 36, 37.5],
    ]);
  });
});

describe('EZD-3045: demo cabinets draw in the demo style', () => {
  const objects = kitchen((stored) => {
    (northBaseAt(stored, 126).data as Data).status = 'demo';
  });
  const { cabinets, counters } = faceCabinets(objects, faceOf(objects, 'north'));

  it('a demo box is under the Demo layer and its lines carry the demo layer; the counter over it is its own demo piece', () => {
    const demo = cabinets.find((c) => c.code === 'B18' && c.x0 === 126)!;
    expect(demo.layer).toBe('demo');
    expect(demo.items.every((i) => i.layer === 'demo')).toBe(true);
    const live = cabinets.find((c) => c.code === 'B18' && c.x0 === 0)!;
    expect(live.items.every((i) => i.layer === 'new')).toBe(true);
    expect(counters.map((c) => [c.x0, c.x1, c.layer])).toEqual([
      [0, 18, 'base_cabinets'],
      [48, 126, 'base_cabinets'],
      [126, 144, 'demo'],
    ]);
    expect(counters[2]!.items.every((i) => i.layer === 'demo')).toBe(true);
  });
});
