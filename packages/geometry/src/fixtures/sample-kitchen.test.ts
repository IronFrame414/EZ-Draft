// EZD-3001 (AC-EZD-3001-1 to -4; spec additions 2026-12-19-model-2-5d-build-spec.md "Sample model" and "Expected
// results"; audit decision row 1 "Keep inside-face"): the sample kitchen fixture. Expected values come from the AC
// text and the ticket's prototype values, never from running the code.
import { describe, expect, it } from 'vitest';
import { objectLookup } from '../cabinets/run';
import { deviceMountHeight, devicePlanPoint } from '../electrical/device-place';
import { outlineAreaSqIn } from '../rooms/area';
import { findRoomOutlines } from '../rooms/outlines';
import { CURRENT_SCHEMA_VERSION, parseStoredObject, type ModelObject } from '../schema';
import { wallLength, type WallObject } from '../walls/wall';
import { sampleKitchenModel } from './sample-kitchen';

function parsed(): ModelObject[] {
  return sampleKitchenModel().map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${o.type} ${r.issue.issue}`);
    return r.object;
  });
}
const of = <T extends ModelObject['type']>(objects: ModelObject[], type: T) =>
  objects.filter((o): o is Extract<ModelObject, { type: T }> => o.type === type);
const walls = (objects: ModelObject[]) => of(objects, 'wall') as WallObject[];
const lower = (s: string) => s.toLowerCase();

// The wall whose inside line lies on the given side of the 145 1/2" x 169 1/2" room (+y north).
function wallAt(objects: ModelObject[], side: 'north' | 'east' | 'west'): WallObject {
  const found = walls(objects).filter((w) => {
    const { start, end } = w.data.geometry;
    if (side === 'north') return start.y === 169.5 && end.y === 169.5;
    if (side === 'east') return start.x === 145.5 && end.x === 145.5;
    return start.x === 0 && end.x === 0;
  });
  expect(found).toHaveLength(1);
  return found[0]!;
}

function codes(objects: ModelObject[], ids: readonly string[]): string[] {
  const lookup = objectLookup(objects);
  return ids.map((id) => {
    const o = lookup(id);
    return o !== null && o.type === 'cabinet_box' ? o.data.attributes.code : `missing ${id}`;
  });
}
const widths = (objects: ModelObject[], ids: readonly string[]) => {
  const lookup = objectLookup(objects);
  return ids.reduce((sum, id) => {
    const o = lookup(id);
    return sum + (o !== null && o.type === 'cabinet_box' ? o.data.attributes.width : 0);
  }, 0);
};

describe('EZD-3001 sample kitchen fixture', () => {
  it('AC-EZD-3001-1: the same objects on every call, all parsing at CURRENT_SCHEMA_VERSION', () => {
    const a = sampleKitchenModel();
    const b = sampleKitchenModel();
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
    expect(a[0]).not.toBe(b[0]);
    expect(new Set(a.map((o) => lower(o.id))).size).toBe(a.length);
    for (const o of a) {
      expect(o.schema_version).toBe(CURRENT_SCHEMA_VERSION);
      expect(parseStoredObject(o).ok, `${o.type} ${o.id}`).toBe(true);
    }
  });

  it('AC-EZD-3001-1: five walls, the south wall split into a 90" demo wall and a 55 1/2" wall', () => {
    const objects = parsed();
    const all = walls(objects);
    expect(all).toHaveLength(5);
    const south = all
      .filter((w) => w.data.geometry.start.y === 0 && w.data.geometry.end.y === 0)
      .map((w) => ({ length: wallLength(w.data.geometry), status: w.data.status }))
      .sort((p, q) => q.length - p.length);
    expect(south).toEqual([
      { length: 90, status: 'demo' },
      { length: 55.5, status: expect.not.stringMatching(/^demo$/) },
    ]);
    for (const w of all) {
      expect(w.data.attributes.thickness).toBe(4.5);
      expect(w.data.attributes.height).toBe(96);
    }
  });

  it('AC-EZD-3001-1: one 32" x 80" door on the west wall, one 36" x 42" window with a 44" sill on the north wall', () => {
    const objects = parsed();
    const openings = of(objects, 'opening');
    const doors = openings.filter((o) => o.data.attributes.kind === 'door');
    const windows = openings.filter((o) => o.data.attributes.kind === 'window');
    expect(openings).toHaveLength(2);
    expect(doors).toHaveLength(1);
    expect(windows).toHaveLength(1);
    const door = doors[0]!.data;
    const window = windows[0]!.data;
    expect([door.attributes.width, door.attributes.height]).toEqual([32, 80]);
    expect(lower(door.geometry.hostWallId!)).toBe(lower(wallAt(objects, 'west').id));
    expect([
      window.attributes.width,
      window.attributes.height,
      window.attributes.sillHeight,
    ]).toEqual([36, 42, 44]);
    expect(lower(window.geometry.hostWallId!)).toBe(lower(wallAt(objects, 'north').id));
    // Prototype: the door's centre is 97 3/4" from the west wall's south inside end.
    expect(door.geometry.center).toEqual({ x: 0, y: 97.75 });
  });

  it('AC-EZD-3001-2: one room outline, 145 1/2" x 169 1/2", 24,662.25 sq in = 171.3 SF', () => {
    const objects = parsed();
    const level = of(objects, 'floor')[0]!.id;
    const outlines = findRoomOutlines(walls(objects), level);
    expect(outlines).toHaveLength(1);
    const ring = outlines[0]!.boundary;
    const xs = ring.map((p) => p.x);
    const ys = ring.map((p) => p.y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(145.5, 9);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(169.5, 9);
    const area = outlineAreaSqIn(ring);
    expect(area).toBeCloseTo(24662.25, 9);
    expect(Math.round((area / 144) * 10) / 10).toBe(171.3);
  });

  it('AC-EZD-3001-3: the north run, the east wall and the island', () => {
    const objects = parsed();
    const runs = of(objects, 'cabinet_run');
    const north = wallAt(objects, 'north');
    const east = wallAt(objects, 'east');
    const onWall = (id: string | null) =>
      runs.filter(
        (r) => (r.data.geometry.hostWallId ?? '').toLowerCase() === (id ?? '').toLowerCase(),
      );

    const northRuns = onWall(north.id);
    expect(northRuns).toHaveLength(1);
    const n = northRuns[0]!.data.attributes;
    expect(codes(objects, n.base)).toEqual(['B18', 'RNG30', 'B18', 'DW24', 'SB36', 'B18']);
    expect(widths(objects, n.base)).toBe(144);
    expect(codes(objects, n.upper)).toEqual(['W1830', 'W1830', 'W2430', 'W1830']);
    // The run starts at the north wall's west inside end.
    expect(northRuns[0]!.data.geometry.start).toEqual({ x: 0, y: 169.5 });

    const eastRuns = onWall(east.id);
    const eastBase = eastRuns.flatMap((r) => codes(objects, r.data.attributes.base));
    expect(eastBase.sort()).toEqual(['REF36', 'T2484']);
    const ref = eastRuns.find((r) => codes(objects, r.data.attributes.base).includes('REF36'))!;
    expect(codes(objects, ref.data.attributes.upper)).toEqual(['W3615']);

    const islands = runs.filter((r) => r.data.geometry.hostWallId === null);
    expect(islands).toHaveLength(1);
    const island = islands[0]!.data.attributes;
    expect(codes(objects, island.base)).toEqual(['B24', 'DB24', 'B24']);
    expect(widths(objects, island.base)).toBe(72);
    expect(island.upper).toEqual([]);
  });

  it('AC-EZD-3001-4: the window centre is the SB36 centre, 108" from the run start', () => {
    const objects = parsed();
    const run = of(objects, 'cabinet_run').find(
      (r) => lower(r.data.geometry.hostWallId ?? '') === lower(wallAt(objects, 'north').id),
    )!;
    const lookup = objectLookup(objects);
    let at = 0;
    let sinkCentre = Number.NaN;
    for (const id of run.data.attributes.base) {
      const o = lookup(id)!;
      if (o.type !== 'cabinet_box') continue;
      if (o.data.attributes.code === 'SB36') sinkCentre = at + o.data.attributes.width / 2;
      at += o.data.attributes.width;
    }
    expect(sinkCentre).toBe(18 + 30 + 18 + 24 + 18);
    const window = of(objects, 'opening').find((o) => o.data.attributes.kind === 'window')!;
    const { start, axis } = run.data.geometry;
    const c = window.data.geometry.center;
    const along = (c.x - start.x) * axis.x + (c.y - start.y) * axis.y;
    expect(along).toBe(108);
  });

  it('AC-EZD-3001-4: the non-demo wall faces total 540" inside, 360.0 SF at 96" high', () => {
    const live = walls(parsed()).filter((w) => w.data.status !== 'demo');
    const total = live.reduce((sum, w) => sum + wallLength(w.data.geometry), 0);
    expect(total).toBe(2 * (145.5 + 169.5) - 90);
    expect(total).toBe(540);
    expect(((total * 96) / 144).toFixed(1)).toBe('360.0');
  });

  it('ticket check: cabinet footprints total 6,900 sq in, leaving 123.4 SF of flooring', () => {
    const boxes = of(parsed(), 'cabinet_box').filter((b) => b.data.attributes.boxType !== 'wall');
    const sqIn = boxes.reduce((s, b) => s + b.data.attributes.width * b.data.attributes.depth, 0);
    expect(sqIn).toBe(114 * 24 + 30 * 26 + 36 * 30 + 24 * 24 + 72 * 24);
    expect(sqIn).toBe(6900);
    expect((Math.round(((145.5 * 169.5) / 144) * 10) - Math.round((sqIn / 144) * 10)) / 10).toBe(
      123.4,
    );
  });

  it('ticket values: island boxes centred at prototype (49 3/4", 73 3/4", 97 3/4"; 75 3/4") from the north-west corner', () => {
    const objects = parsed();
    const run = of(objects, 'cabinet_run').find((r) => r.data.geometry.hostWallId === null)!;
    const { start, axis } = run.data.geometry;
    expect(axis).toEqual({ x: 1, y: 0 });
    const lookup = objectLookup(objects);
    let at = 0;
    const centres = run.data.attributes.base.map((id) => {
      const o = lookup(id)!;
      const w = o.type === 'cabinet_box' ? o.data.attributes.width : 0;
      const d = o.type === 'cabinet_box' ? o.data.attributes.depth : 0;
      at += w;
      // Off every wall the front is the axis's left side, +y here.
      return { x: start.x + at - w / 2, ySouth: 169.5 - (start.y + d / 2) };
    });
    expect(centres).toEqual([
      { x: 49.75, ySouth: 75.75 },
      { x: 73.75, ySouth: 75.75 },
      { x: 97.75, ySouth: 75.75 },
    ]);
  });

  it('ticket values: devices at the prototype places', () => {
    // EZD-3014b: a wall device's place and height are its host's (devicePlanPoint, deviceMountHeight).
    const model = parsed();
    const devices = of(model, 'device').map((d) => ({
      kind: d.data.attributes.kind,
      ...devicePlanPoint(d, model),
      height: deviceMountHeight(d) ?? null,
      gfci: d.data.attributes.protection === 'gfci',
    }));
    const gfci = devices.filter((d) => d.gfci);
    expect(gfci.map((d) => [d.x, d.y, d.height])).toEqual([
      [8.75, 169.5, 42],
      [56.75, 169.5, 42],
      [77.75, 169.5, 42],
      [135.75, 169.5, 42],
    ]);
    expect(devices).toContainEqual({
      kind: 'switch_single',
      x: 0,
      y: 79.75,
      height: 48,
      gfci: false,
    });
    expect(devices).toContainEqual({
      kind: 'receptacle_duplex',
      x: 0,
      y: 79.75,
      height: 16,
      gfci: false,
    });
    expect(devices).toContainEqual({
      kind: 'receptacle_duplex',
      x: 0,
      y: 37.75,
      height: 16,
      gfci: false,
    });
    // East wall, 42 3/4" from its north inside end: 169 1/2 - 42 3/4 = 126 3/4.
    expect(devices).toContainEqual({
      kind: 'receptacle_duplex',
      x: 145.5,
      y: 126.75,
      height: 48,
      gfci: false,
    });
    // Non-demo south wall, from its east inside end: 145 1/2 - 17 3/4 = 127 3/4; 145 1/2 - 42 3/4 = 102 3/4.
    expect(devices).toContainEqual({
      kind: 'switch_3way',
      x: 127.75,
      y: 0,
      height: 48,
      gfci: false,
    });
    expect(devices).toContainEqual({
      kind: 'receptacle_duplex',
      x: 102.75,
      y: 0,
      height: 16,
      gfci: false,
    });
    // Recessed lights: prototype y south from the north wall, 169 1/2 - 45 3/4 = 123 3/4, 169 1/2 - 132 3/4 = 36 3/4.
    const cans = devices.filter((d) => d.kind === 'recessed_light').map((d) => [d.x, d.y]);
    expect(cans).toEqual([
      [29.75, 123.75],
      [105.75, 123.75],
      [29.75, 36.75],
      [105.75, 36.75],
    ]);
    expect(devices).toHaveLength(14);
  });
});
