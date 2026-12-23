// EZD-1001c (AC-EZD-1001c-1 "one mesh group per cabinet, top, fixture and device id"; vault/build/assumptions/
// EZD-1001c.md Settled "Sizes the model doesn't hold", "Which field holds an object's finish"). The model is
// fixtures/kitchen-3d.model.json (fixtures/kitchen-3d.md). Expected boxes are worked by hand from the model and the
// S04 board's heights: 34 1/2" base boxes, a 1 1/2" countertop (top at 36"), an 18" gap, so uppers start at 54";
// S03 device heights as takeoff/counts.ts lists them. No fixture display height is asserted (display only).
import { describe, expect, it } from 'vitest';
import { cabinetRunLayout, CABINET_BACKSPLASH_GAP, CABINET_COUNTERTOP_THICKNESS } from '../cabinets';
import { cutoutCorners } from '../countertops/cutout';
import { fixtureOutline } from '../fixtures/fixtures';
import {
  NICHE_DEPTH_IN,
  showerBenchAt,
  showerCurbAt,
  showerGlassAt,
  showerNichesAt,
} from '../fixtures/tile-shower';
import {
  DEFAULT_FAN_BLADE_SPAN_IN,
  DEVICE_KINDS,
  FIXTURE_KINDS,
  parseModelDocument,
  type ModelObject,
  type Point,
} from '../schema';
import { DEVICE_USUAL_HEIGHT_IN } from '../takeoff/counts';
import { DEFAULT_WALL_HEIGHT_IN } from '../walls/wall';
import model from './fixtures/kitchen-3d.model.json';
import type { BeamBox } from './ceiling-mesh';
import {
  FIXTURE_DISPLAY_BOTTOM_IN,
  FIXTURE_DISPLAY_HEIGHT_IN,
  objectSolids,
  SOLID_BACKSPLASH_GAP_IN,
  SOLID_COUNTERTOP_THICKNESS_IN,
  SOLID_DEFAULT_CEILING_IN,
  SOLID_DEVICE_HEIGHT_IN,
  SOLID_FAN_IN,
  SOLID_NICHE_DEPTH_IN,
  type SolidSource,
} from './object-solids';

const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const CAT1 = 'c0000000-0000-4000-8000-000000000001';
const CAT2 = 'c0000000-0000-4000-8000-000000000002';
const CAT3 = 'c0000000-0000-4000-8000-000000000003';
const B36 = uid(0x41);
const SB36 = uid(0x42);
const TALL = uid(0x43);
const UPPER_1 = uid(0x44);
const UPPER_2 = uid(0x45);
const RUN = uid(0x51);
const TOP = uid(0x61);
const SINK = uid(0x71);
const RANGE = uid(0x72);
const FRIDGE = uid(0x73);
const DISHWASHER = uid(0x74);
const RECEPTACLE_TYPED = uid(0x81);
const RECEPTACLE = uid(0x82);
const SWITCH = uid(0x83);
const LIGHT = uid(0x84);
const SHOWER = uid(0x91);

const objects = (model as { objects: SolidSource[] }).objects;
const ctx = { ceilingAt: () => 96, heightOf: () => null };

// [min x, min y, min z, max x, max y, max z] of a box.
const extent = (b: BeamBox) => {
  const r = (n: number) => Math.round(n * 1e6) / 1e6 + 0;
  const at = (i: 0 | 1 | 2, f: (...n: number[]) => number) => r(f(...b.map((p) => p[i])));
  return [at(0, Math.min), at(1, Math.min), at(2, Math.min), at(0, Math.max), at(1, Math.max), at(2, Math.max)];
};
const planExtent = (pts: readonly Point[]) => [
  Math.min(...pts.map((p) => p.x)),
  Math.min(...pts.map((p) => p.y)),
  Math.max(...pts.map((p) => p.x)),
  Math.max(...pts.map((p) => p.y)),
];
const moved = (id: string, change: (data: Record<string, never>) => unknown): SolidSource[] =>
  objects.map((o) => (o.id === id ? { ...o, data: change(o.data as Record<string, never>) } : o));

describe('EZD-1001c 3D test model', () => {
  it('is a valid model document', () => {
    const parsed = parseModelDocument(model);
    expect(parsed.ok).toBe(true);
  });
});

describe('EZD-1001c object solids', () => {
  const solids = objectSolids(objects, ctx);

  it('AC-EZD-1001c-1 gives one solid per cabinet, top, fixture, device and shower id, and none for a run', () => {
    expect([...solids.keys()].sort()).toEqual(
      [
        B36,
        SB36,
        TALL,
        UPPER_1,
        UPPER_2,
        TOP,
        SINK,
        RANGE,
        FRIDGE,
        DISHWASHER,
        RECEPTACLE_TYPED,
        RECEPTACLE,
        SWITCH,
        LIGHT,
        SHOWER,
      ].sort(),
    );
    expect(solids.has(RUN)).toBe(false);
    const kinds = (k: string) => [...solids.values()].filter((s) => s.kind === k).length;
    expect([kinds('cabinet'), kinds('top'), kinds('fixture'), kinds('device'), kinds('shower')]).toEqual([
      5, 1, 4, 4, 1,
    ]);
  });

  it('stands base boxes on the floor against the wall, fronts into the room, and uppers 18" over the countertop', () => {
    // The run starts at (0, 120) on the north wall's face and runs east; its front is south.
    expect(extent(solids.get(B36)!.boxes[0]!)).toEqual([0, 96, 0, 36, 120, 34.5]);
    expect(extent(solids.get(SB36)!.boxes[0]!)).toEqual([36, 96, 0, 72, 120, 34.5]);
    expect(extent(solids.get(TALL)!.boxes[0]!)).toEqual([72, 96, 0, 96, 120, 84]);
    // 34 1/2" + 1 1/2" + 18" = 54"; 30" high; 12" deep.
    expect(extent(solids.get(UPPER_1)!.boxes[0]!)).toEqual([0, 108, 54, 36, 120, 84]);
    expect(extent(solids.get(UPPER_2)!.boxes[0]!)).toEqual([36, 108, 54, 72, 120, 84]);
  });

  it('stands a run off every wall with its front on the left of its axis', () => {
    const free = moved(RUN, (d) => ({ ...d, geometry: { ...(d.geometry as object), hostWallId: null } }));
    // Axis east: the left side is north.
    expect(extent(objectSolids(free, ctx).get(B36)!.boxes[0]!)).toEqual([0, 120, 0, 36, 144, 34.5]);
  });

  it('starts uppers at 18" when the run has no counter-height base box', () => {
    const tallOnly = moved(RUN, (d) => ({
      ...d,
      attributes: { ...(d.attributes as object), base: [TALL] },
    }));
    expect(extent(objectSolids(tallOnly, ctx).get(UPPER_1)!.boxes[0]!)).toEqual([0, 108, 18, 36, 120, 48]);
  });

  it('lays the countertop on its base boxes with the sink cutout as a hole', () => {
    const top = solids.get(TOP)!;
    expect(top.boxes).toEqual([]);
    expect(top.slab!.bottom).toBe(34.5);
    expect(top.slab!.top).toBe(36);
    expect(planExtent(top.slab!.outer)).toEqual([0, 94.5, 72, 120]);
    expect(top.slab!.holes).toHaveLength(1);
    // A 30" x 18" cutout centred on (54, 108).
    expect(planExtent(top.slab!.holes[0]!)).toEqual([39, 99, 69, 117]);
  });

  it('sets a top with no base box under it on 34 1/2"', () => {
    const bare = objects.filter((o) => o.type !== 'cabinet_run');
    const top = objectSolids(bare, ctx).get(TOP)!;
    expect([top.slab!.bottom, top.slab!.top]).toEqual([34.5, 36]);
  });

  it('names the finish field of each kind: cabinets catalogItemId, tops materialItemId, fixtures catalogItemId', () => {
    expect(solids.get(B36)!.finish).toBe(CAT1);
    expect(solids.get(SB36)!.finish).toBeNull();
    expect(solids.get(TOP)!.finish).toBe(CAT2);
    expect(solids.get(RANGE)!.finish).toBe(CAT3);
    expect(solids.get(SINK)!.finish).toBeNull();
  });

  it('draws a fixture as a box of its width and depth, as high as its catalog item when that is known', () => {
    // The range: 30" x 25" centred on (120, 107.5).
    const own = extent(solids.get(RANGE)!.boxes[0]!);
    expect([own[0], own[1], own[3], own[4]]).toEqual([105, 95, 135, 120]);
    const linked = objectSolids(objects, { ...ctx, heightOf: (id) => (id === CAT3 ? 40 : null) });
    expect(extent(linked.get(RANGE)!.boxes[0]!)).toEqual([105, 95, 0, 135, 120, 40]);
    // A fixture with no catalog item keeps its display height whatever the catalog holds.
    expect(linked.get(FRIDGE)!.boxes).toEqual(solids.get(FRIDGE)!.boxes);
  });

  it('sets wall devices at their stored height, or 16" for a receptacle and 48" for a switch', () => {
    const mid = (id: string, from = solids) => {
      const e = extent(from.get(id)!.boxes[0]!);
      return [(e[0]! + e[3]!) / 2, (e[1]! + e[4]!) / 2, (e[2]! + e[5]!) / 2];
    };
    // EZD-3014b: each stands on its host wall's inside face (north y = 120, south y = 0, west x = 0) at its host height.
    expect(mid(RECEPTACLE_TYPED)).toEqual([30, 120, 42]);
    expect(mid(RECEPTACLE)).toEqual([90, 0, 16]);
    expect(mid(SWITCH)).toEqual([0, 60, 48]);
    // With no host and no height: 16" for a receptacle and 48" for a switch, at the stored point.
    const unhosted = (id: string) =>
      moved(id, (d) => ({ ...d, geometry: { point: (d.geometry as { point: Point }).point } }));
    expect(mid(RECEPTACLE, objectSolids(unhosted(RECEPTACLE), ctx))).toEqual([90, 0, 16]);
    expect(mid(SWITCH, objectSolids(unhosted(SWITCH), ctx))).toEqual([0, 60, 48]);
  });

  it('hangs a light from the ceiling surface above its point', () => {
    const asked: Point[] = [];
    const sloped = objectSolids(objects, {
      heightOf: () => null,
      ceilingAt: (p) => {
        asked.push(p);
        return 132;
      },
    });
    expect(asked).toEqual([{ x: 72, y: 60 }]);
    const e = extent(sloped.get(LIGHT)!.boxes[0]!);
    expect(e[5]).toBe(132);
    expect([(e[0]! + e[3]!) / 2, (e[1]! + e[4]!) / 2]).toEqual([72, 60]);
    // No room over the point: the default wall height.
    const none = objectSolids(objects, { heightOf: () => null, ceilingAt: () => null });
    expect(extent(none.get(LIGHT)!.boxes[0]!)[5]).toBe(96);
  });

  it('draws the shower curb, bench and niche as boxes and its glass apart', () => {
    const s = solids.get(SHOWER)!;
    expect(s.boxes.map(extent)).toEqual([
      // Curb: 4" wide and high inside side 0 (y = 60).
      [148.5, 60, 0, 208.5, 64, 4],
      // Bench: 18" along side 3 from the corner at (148.5, 96), 14" out, 17" high.
      [148.5, 78, 0, 162.5, 96, 17],
      // Niche: 12" wide centred on side 2 (y = 96), 3 1/2" into the wall, 48" to 72".
      [172.5, 96, 48, 184.5, 99.5, 72],
    ]);
    // Two 30" pieces end to end on side 0, standing on the 4" curb.
    expect(s.glass.map(extent).map((e) => [e[0], e[3], e[2]])).toEqual([
      [148.5, 178.5, 4],
      [178.5, 208.5, 4],
    ]);
  });

  it('leaves out an object it cannot read', () => {
    const broken = moved(SINK, () => ({ geometry: {}, attributes: { kind: 'sink' } }));
    const out = objectSolids(broken, ctx);
    expect(out.has(SINK)).toBe(false);
    expect(out.has(RANGE)).toBe(true);
  });
});

// The rules this file works for itself (it imports no module, 11 Budgets) stay equal to the modules that own them.
describe('EZD-1001c object solids agree with the modules they mirror', () => {
  const doc = parseModelDocument(model);
  if (!doc.ok) throw new Error('model');
  const typed = doc.document.objects;
  const solids = objectSolids(objects, ctx);
  const of = <T extends ModelObject['type']>(id: string, type: T) =>
    typed.find((o) => o.id === id && o.type === type) as Extract<ModelObject, { type: T }>;

  it('cabinet heights are cabinetRunLayout\'s', () => {
    expect(SOLID_COUNTERTOP_THICKNESS_IN).toBe(CABINET_COUNTERTOP_THICKNESS);
    expect(SOLID_BACKSPLASH_GAP_IN).toBe(CABINET_BACKSPLASH_GAP);
    const layout = cabinetRunLayout(of(RUN, 'cabinet_run'), typed);
    for (const slot of [...layout.base, ...layout.upper]) {
      const e = extent(solids.get(slot.id)!.boxes[0]!);
      expect([e[0], e[3], e[5]]).toEqual([slot.x, slot.x + slot.width, slot.top]);
      expect(e[2]).toBe(slot.row === 'base' ? 0 : slot.bottom);
    }
  });

  it('the cutout and the fixture outlines are cutoutCorners\' and fixtureOutline\'s', () => {
    const piece = of(TOP, 'countertop_piece');
    expect(planExtent(solids.get(TOP)!.slab!.holes[0]!)).toEqual(
      planExtent(cutoutCorners(piece.data.attributes.cutouts![0]!)),
    );
    for (const id of [SINK, RANGE, FRIDGE, DISHWASHER]) {
      const e = extent(solids.get(id)!.boxes[0]!);
      expect([e[0], e[1], e[3], e[4]]).toEqual(planExtent(fixtureOutline(of(id, 'fixture').data)));
    }
  });

  it('the shower parts are tile-shower.ts\'s', () => {
    const shower = of(SHOWER, 'tile_shower').data;
    const [curb, bench, niche] = solids.get(SHOWER)!.boxes.map(extent) as [number[], number[], number[]];
    const side0 = shower.geometry.footprint;
    const inner = showerCurbAt(shower)!;
    expect([curb[0], curb[1], curb[3], curb[4]]).toEqual(
      planExtent([side0[0]!, side0[1]!, inner.from, inner.to]),
    );
    expect([bench[0], bench[1], bench[3], bench[4]]).toEqual(planExtent(showerBenchAt(shower)!));
    const n = showerNichesAt(shower)[0]!;
    expect([niche[0], niche[3]]).toEqual([Math.min(n.from.x, n.to.x), Math.max(n.from.x, n.to.x)]);
    expect(SOLID_NICHE_DEPTH_IN).toBe(NICHE_DEPTH_IN);
    const glass = showerGlassAt(shower);
    expect(solids.get(SHOWER)!.glass.map(extent).map((e) => [e[0], e[3]])).toEqual(
      glass.map((g) => [Math.min(g.from.x, g.to.x), Math.max(g.from.x, g.to.x)]),
    );
  });

  it('device heights, the fan span and the default ceiling are the shared ones', () => {
    expect(SOLID_DEVICE_HEIGHT_IN).toEqual(DEVICE_USUAL_HEIGHT_IN);
    expect(Object.keys(SOLID_DEVICE_HEIGHT_IN).sort()).toEqual([...DEVICE_KINDS].sort());
    expect(SOLID_FAN_IN.span).toBe(DEFAULT_FAN_BLADE_SPAN_IN);
    expect(SOLID_DEFAULT_CEILING_IN).toBe(DEFAULT_WALL_HEIGHT_IN);
  });

  it('every fixture kind has a display height, and only fixture kinds have a raised underside', () => {
    expect(Object.keys(FIXTURE_DISPLAY_HEIGHT_IN).sort()).toEqual([...FIXTURE_KINDS].sort());
    for (const k of Object.keys(FIXTURE_DISPLAY_BOTTOM_IN)) expect(FIXTURE_KINDS).toContain(k);
  });
});
