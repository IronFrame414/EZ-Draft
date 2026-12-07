// EZD-663 (AC-EZD-663-1 "A stair with 14 risers at 7 3/4 in. yields 13 tread boxes, the top tread's upper face at 13
// times 7 3/4 in. (100 3/4 in.) above the floor"; AC-EZD-663-2 "Each phase 57 object with 3D yields one mesh group with
// its id ...; floor drains and valves yield none"; vault/build/assumptions/EZD-663.md Settled "3D heights not in the
// model": appliances and generators 48 in., fireplace box 54 in. with its chimney to the ceiling, pool and spa
// recessed 48 in. and 36 in., guard panel 2 in.). The objects are the phase 57 samples of schema/samples/v8.json
// (EZD-644). Footprints are pinned to the plan symbols (fixtures/stair-drawing.ts, fireplaces/fireplace-symbol.ts).
import { describe, expect, it } from 'vitest';
import {
  FIREPLACE_CHIMNEY_IN,
  FIREPLACE_DRAWN_DEPTH_IN,
  FIREPLACE_WALL_IN,
  fireplaceChimney,
  fireplaceMasonry,
  type FireplaceObject,
} from '../fireplaces/fireplace-symbol';
import { stairNosingLines, stairOutline, type StairObject } from '../fixtures/stair-drawing';
import { HVAC_KINDS, type Point } from '../schema';
import samples from '../schema/samples/v8.json';
import type { BeamBox } from './ceiling-mesh';
import {
  APPLIANCE_DISPLAY_HEIGHT_IN,
  FIREPLACE_BOX_HEIGHT_IN,
  FUEL_APPLIANCE_KINDS,
  GUARD_PANEL_IN,
  isGlassBlockWall,
  POOL_RECESS_IN,
  SOLID_FIREPLACE_CHIMNEY_IN,
  SOLID_FIREPLACE_DEPTH_IN,
  SOLID_FIREPLACE_WALL_IN,
} from './code-object-solids';
import {
  objectSolids,
  SOLID_DEFAULT_CEILING_IN,
  type ObjectSolid,
  type SolidContext,
  type SolidSource,
} from './object-solids';

type Sample = { id: string; type: string; data: Record<string, unknown> };
const all = (samples as { objects: Sample[] }).objects;
const byId = (id: string): Sample => all.find((o) => o.id === id)!;
const STAIR = byId('6a44e644-0001-4e00-8a00-000000000001');
const GUARD = byId('6a44e644-0002-4e00-8a00-000000000002');
const RAMP = byId('6a44e644-0003-4e00-8a00-000000000003');
const LOFT = byId('6a44e644-0004-4e00-8a00-000000000004');
const SKYLIGHT = byId('6a44e644-0005-4e00-8a00-000000000005');
const FIREPLACE = byId('6a44e644-0006-4e00-8a00-000000000006');
const SPA = byId('6a44e644-0007-4e00-8a00-000000000007');
const VALVE = byId('6a44e644-0008-4e00-8a00-000000000008');
const GARAGE = byId('6a44e644-0009-4e00-8a00-000000000009');
const DRAIN = byId('6a44e644-0010-4e00-8a00-000000000010');
const FURNACE = byId('6a44e644-0011-4e00-8a00-000000000011');
const GENERATOR = byId('6a44e644-0022-4e00-8a00-000000000022');
const HOST = byId('aaf876ba-3f51-4bdc-a79b-74af4fe95f45');
const GLASS_WALL = byId('6a44e644-0025-4e00-8a00-000000000025');

const NONE: SolidContext = { ceilingAt: () => null, heightOf: () => null };
const solidsOf = (objects: readonly Sample[], ctx: SolidContext = NONE) =>
  objectSolids(objects as SolidSource[], ctx);
const one = (o: Sample, ctx: SolidContext = NONE, more: Sample[] = []): ObjectSolid | undefined =>
  solidsOf([o, ...more], ctx).get(o.id);

const zs = (b: BeamBox) => b.map((p) => p[2]);
const plan = (b: BeamBox): Point[] => b.slice(0, 4).map(([x, y]) => ({ x, y }));
const sameSet = (a: readonly Point[], b: readonly Point[]) => {
  const key = (p: Point) => `${p.x.toFixed(6)},${p.y.toFixed(6)}`;
  expect(a.map(key).sort()).toEqual(b.map(key).sort());
};

describe('EZD-663 AC-1 stair massing', () => {
  it('a stair with 14 risers at 7 3/4 in. gives 13 tread boxes, the top one at 100 3/4 in.', () => {
    const attrs = STAIR.data.attributes as { riserCount: number; riserHeight: number };
    expect(attrs.riserCount).toBe(14);
    expect(attrs.riserHeight).toBe(7.75);
    const s = one(STAIR)!;
    expect(s.kind).toBe('stair');
    expect(s.boxes).toHaveLength(13);
    const tops = s.boxes.map((b) => Math.max(...zs(b)));
    expect(Math.max(...tops)).toBeCloseTo(100.75, 9);
    // Each tread stands on the floor and is one riser higher than the one before it.
    tops.forEach((t, i) => expect(t).toBeCloseTo((i + 1) * 7.75, 9));
    for (const b of s.boxes) expect(Math.min(...zs(b))).toBe(0);
  });

  it('lays the treads out as the plan symbol lays out the nosings', () => {
    const s = one(STAIR)!;
    const o = STAIR as unknown as StairObject;
    const nosings = stairNosingLines(o);
    // Tread k's front edge is nosing k; the last tread's back edge is the outline's top riser.
    const edge = (b: BeamBox, i: number, j: number) => [plan(b)[i]!, plan(b)[j]!];
    // A box's corners run front left, back left, back right, front right (along the flight, then across it).
    s.boxes.forEach((b, k) => sameSet(edge(b, 0, 3), [nosings[k]!.from, nosings[k]!.to]));
    const outline = stairOutline(o);
    sameSet(edge(s.boxes[12]!, 1, 2), [outline[2], outline[3]]);
  });
});

describe('EZD-663 AC-2 one solid per phase 57 object with 3D', () => {
  const objects = [
    STAIR,
    GUARD,
    RAMP,
    LOFT,
    SKYLIGHT,
    FIREPLACE,
    SPA,
    VALVE,
    GARAGE,
    DRAIN,
    FURNACE,
    GENERATOR,
    HOST,
  ];
  const solids = solidsOf(objects);

  it('gives each its kind and leaves floor drains and valves out', () => {
    expect(Object.fromEntries([...solids].map(([id, s]) => [id, s.kind]))).toEqual({
      [STAIR.id]: 'stair',
      [GUARD.id]: 'guard',
      [RAMP.id]: 'ramp',
      [LOFT.id]: 'loft',
      [SKYLIGHT.id]: 'skylight',
      [FIREPLACE.id]: 'fireplace',
      [SPA.id]: 'pool',
      [GARAGE.id]: 'garage_door',
      [FURNACE.id]: 'appliance',
      [GENERATOR.id]: 'appliance',
    });
    expect(solids.has(DRAIN.id)).toBe(false);
    expect(solids.has(VALVE.id)).toBe(false);
  });

  it('draws a guard as a 2 in. panel its height tall along its points', () => {
    const s = solids.get(GUARD.id)!;
    expect(s.boxes).toHaveLength(1);
    const b = s.boxes[0]!;
    expect(Math.min(...zs(b))).toBe(0);
    expect(Math.max(...zs(b))).toBe(36);
    // Points (318, 40) to (318, 170): the panel runs 130 in. along y and 2 in. across x.
    const xs = b.map((p) => p[0]);
    const ys = b.map((p) => p[1]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(GUARD_PANEL_IN, 9);
    expect(Math.min(...ys)).toBeCloseTo(40, 9);
    expect(Math.max(...ys)).toBeCloseTo(170, 9);
    expect(GUARD_PANEL_IN).toBe(2);
  });

  it('draws a ramp as a wedge from the floor at its bottom edge to its rise at the far edge', () => {
    const b = solids.get(RAMP.id)!.boxes[0]!;
    // Boundary (400,-60) (436,-60) (436,0) (400,0), bottom edge first; rise 5 in.
    expect(b.slice(4)).toEqual([
      [400, -60, 0],
      [436, -60, 0],
      [436, 0, 5],
      [400, 0, 5],
    ]);
    expect(zs(b).slice(0, 4)).toEqual([0, 0, 0, 0]);
  });

  it('draws a loft as a slab whose underside is its clear height below', () => {
    const s = solids.get(LOFT.id)!;
    expect(s.slab!.bottom).toBe(84);
    expect(s.slab!.top).toBeGreaterThan(84);
    expect(s.slab!.outer).toEqual((LOFT.data.geometry as { boundary: Point[] }).boundary);
  });

  it('draws a skylight as a glass pane at its height above the floor, else at the ceiling', () => {
    const s = solids.get(SKYLIGHT.id)!;
    expect(s.boxes).toEqual([]);
    expect(s.glass).toHaveLength(1);
    expect(Math.max(...zs(s.glass[0]!))).toBe(120);
    // 22.5 in. along x by 46.5 in. across, centred on (120, 60).
    const xs = s.glass[0]!.map((p) => p[0]);
    const ys = s.glass[0]!.map((p) => p[1]);
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([108.75, 131.25]);
    expect([Math.min(...ys), Math.max(...ys)]).toEqual([36.75, 83.25]);
    const noHeight = {
      ...SKYLIGHT,
      data: {
        ...SKYLIGHT.data,
        attributes: { ...(SKYLIGHT.data.attributes as object), heightAboveFloor: null },
      },
    };
    expect(Math.max(...zs(one(noHeight, { ...NONE, ceilingAt: () => 108 })!.glass[0]!))).toBe(108);
    expect(Math.max(...zs(one(noHeight)!.glass[0]!))).toBe(SOLID_DEFAULT_CEILING_IN);
  });

  it('draws a garage door as a closed panel filling its opening on the wall centre line', () => {
    const b = solids.get(GARAGE.id)!.boxes[0]!;
    // 192 in. wide centred at x 96 on a wall from (0,0) to (120,0), 84 in. tall from the floor; the wall is 4.5 in.
    // thick to the right of its line, so its centre line is y = -2.25.
    const xs = b.map((p) => p[0]);
    const ys = b.map((p) => p[1]);
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([0, 192]);
    expect((Math.min(...ys) + Math.max(...ys)) / 2).toBeCloseTo(-2.25, 9);
    expect([Math.min(...zs(b)), Math.max(...zs(b))]).toEqual([0, 84]);
  });

  it('draws a glass block window as a translucent panel the unit thick, and ignores other windows', () => {
    const attrs = GARAGE.data.attributes as Record<string, unknown>;
    const window = (infill: string | null): Sample => ({
      ...GARAGE,
      data: {
        ...GARAGE.data,
        attributes: {
          ...attrs,
          kind: 'window',
          width: 32,
          height: 48,
          sillHeight: 36,
          infill,
          glassBlockUnit: infill === null ? null : { unitType: 'standard', thickness: 3.875 },
        },
      },
    });
    const s = one(window('glass_block'), NONE, [HOST])!;
    expect(s.kind).toBe('glass_block');
    expect(s.boxes).toEqual([]);
    const ys = s.glass[0]!.map((p) => p[1]);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(3.875, 9);
    expect([Math.min(...zs(s.glass[0]!)), Math.max(...zs(s.glass[0]!))]).toEqual([36, 84]);
    expect(one(window(null), NONE, [HOST])).toBeUndefined();
  });

  it('draws a fireplace as its masonry box 54 in. tall and its chimney to the ceiling', () => {
    const s = one(FIREPLACE, { ...NONE, ceilingAt: () => 100 })!;
    expect(s.boxes).toHaveLength(2);
    const o = FIREPLACE as unknown as FireplaceObject;
    const [masonry, chimney] = s.boxes as [BeamBox, BeamBox];
    // The masonry's outer corners are the U outline's first four points.
    sameSet(plan(masonry), fireplaceMasonry(o).slice(0, 4));
    expect([Math.min(...zs(masonry)), Math.max(...zs(masonry))]).toEqual([0, FIREPLACE_BOX_HEIGHT_IN]);
    expect(FIREPLACE_BOX_HEIGHT_IN).toBe(54);
    sameSet(plan(chimney), fireplaceChimney(o)!);
    expect([Math.min(...zs(chimney)), Math.max(...zs(chimney))]).toEqual([0, 100]);
    const noChimney = {
      ...FIREPLACE,
      data: { ...FIREPLACE.data, attributes: { ...(FIREPLACE.data.attributes as object), chimney: 'none' } },
    };
    expect(one(noChimney)!.boxes).toHaveLength(1);
  });

  it('draws fuel appliances and generators 48 in. tall at their width and depth', () => {
    for (const o of [FURNACE, GENERATOR]) {
      const b = solids.get(o.id)!.boxes[0]!;
      expect([Math.min(...zs(b)), Math.max(...zs(b))]).toEqual([0, 48]);
      const xs = b.map((p) => p[0]);
      const ys = b.map((p) => p[1]);
      expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(22, 9);
      expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(30, 9);
    }
    expect(APPLIANCE_DISPLAY_HEIGHT_IN).toBe(48);
  });

  it('gives no box to the HVAC kinds before phase 57', () => {
    const attrs = FURNACE.data.attributes as Record<string, unknown>;
    for (const kind of ['supply', 'return', 'air_handler', 'condenser', 'exhaust_fan']) {
      const o = { ...FURNACE, data: { ...FURNACE.data, attributes: { ...attrs, kind } } };
      expect(one(o)).toBeUndefined();
    }
    // The twelve phase 57 kinds (EZD-655) are the HVAC kinds after the exhaust fan.
    expect([...FUEL_APPLIANCE_KINDS]).toEqual(HVAC_KINDS.slice(HVAC_KINDS.indexOf('exhaust_fan') + 1));
  });

  it('recesses a spa 36 in. and a pool 48 in. below the floor, with a water plane at the floor', () => {
    const attrs = SPA.data.attributes as Record<string, unknown>;
    const as = (kind: string) =>
      one({ ...SPA, data: { ...SPA.data, attributes: { ...attrs, kind } } })!;
    // The sample spa has a 36 in. rim height; the massing does not read it (Settled row).
    const spa = solids.get(SPA.id)!;
    expect(spa.slab!.bottom).toBe(-36);
    expect(spa.water!.top).toBe(0);
    expect(spa.slab!.top).toBeLessThanOrEqual(spa.water!.bottom);
    expect(as('pool').slab!.bottom).toBe(-48);
    expect(POOL_RECESS_IN).toEqual({ pool: 48, spa: 36 });
  });
});

describe('EZD-663 glass block walls', () => {
  it('reads a wall with a glass block layer as glass block', () => {
    expect(isGlassBlockWall(GLASS_WALL.data.attributes)).toBe(true);
    expect(isGlassBlockWall(HOST.data.attributes)).toBe(false);
  });
});

describe('EZD-663 numbers shared with the plan symbols', () => {
  it('match fireplace-symbol.ts', () => {
    expect(SOLID_FIREPLACE_DEPTH_IN).toBe(FIREPLACE_DRAWN_DEPTH_IN);
    expect(SOLID_FIREPLACE_WALL_IN).toBe(FIREPLACE_WALL_IN);
    expect(SOLID_FIREPLACE_CHIMNEY_IN).toEqual(FIREPLACE_CHIMNEY_IN);
  });

  it('take the chimney to the default ceiling where no room covers it', () => {
    const chimney = one(FIREPLACE)!.boxes[1]!;
    expect(Math.max(...zs(chimney))).toBe(SOLID_DEFAULT_CEILING_IN);
  });
});
