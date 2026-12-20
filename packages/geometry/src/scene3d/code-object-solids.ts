// EZD-663 (Q-0789; Q-0775; S07 Layers; phase-57 EZD-663 scope; AC-EZD-663-1, -2; vault/build/assumptions/EZD-663.md
// Settled "3D heights not in the model", "Floor elevation"): simple massing for the phase 57 code-rule objects, one
// solid per object id. Display only. Heights are above the object's own floor (the scene lifts each floor's group).
// - stair: a box per tread (risers − 1 of them), from the floor to the tread's top at its riser count times the riser
//   height, laid out as the plan symbol lays out the nosings (fixtures/stair-drawing.ts);
// - guard: a GUARD_PANEL_IN thick panel along each segment, its height tall;
// - ramp: a wedge, its bottom edge (boundary[0] to boundary[1]) at the floor and its far edge at its rise;
// - loft: a slab whose underside is its clear height below;
// - skylight: a glass pane at its height above the floor, else at the ceiling over it;
// - garage door: a closed panel filling its opening, on the host wall's centre line; a glass block window: a
//   translucent panel in its opening, the unit's thickness;
// - fireplace: its masonry box (fireplaces/fireplace-symbol.ts footprint) FIREPLACE_BOX_HEIGHT_IN tall, and its chimney
//   box from the floor to the ceiling;
// - fuel-burning appliances and generators: a box at their width and depth, APPLIANCE_DISPLAY_HEIGHT_IN tall;
// - pool and spa: a basin recessed its depth below the floor with a water plane at the floor.
// Like object-solids.ts this file imports types alone (11 Budgets); the shared numbers are pinned to their modules by
// code-object-solids.test.ts.
import type { Point } from '../schema/common';
import type { HvacKind } from '../schema/existing-details';
import type { BeamBox, Vec3 } from './ceiling-mesh';
import type { ObjectSolid, SolidContext, SolidSlab, SolidSource } from './object-solids';

/** Settled "3D heights not in the model": fuel appliances and generators. */
export const APPLIANCE_DISPLAY_HEIGHT_IN = 48;
/** Settled: the fireplace box; its chimney goes to the ceiling. */
export const FIREPLACE_BOX_HEIGHT_IN = 54;
/** Settled: pools are recessed 48 in. and spas 36 in. */
export const POOL_RECESS_IN = { pool: 48, spa: 36 } as const;
/** Settled: the guard panel's thickness. */
export const GUARD_PANEL_IN = 2;
/** Open row "Garage door panel": the closed door's panel thickness (as the guard panel). */
export const GARAGE_DOOR_PANEL_IN = 2;
/** EZD-3042 Open row "Door and window meshes": a closed door leaf's thickness (a standard 1 3/4 in. door). */
export const DOOR_LEAF_IN = 1.75;
/** EZD-3042 Open row "Door and window meshes": a window's glass pane, as the skylight pane. */
export const WINDOW_PANE_IN = 0.5;
/** Open row "Loft slab": the loft floor's thickness. */
export const LOFT_SLAB_IN = 10;
/** Open row "Glass block": a glass block infill with no unit given is a standard unit (RC-030: 3 7/8 in.). */
export const GLASS_BLOCK_DEFAULT_IN = 3.875;
/** Open row "Skylight pane": the pane's thickness, its top at the skylight's height. */
export const SKYLIGHT_PANE_IN = 0.5;
/** Open row "Pool water plane": the water's thickness, its top at the rim. */
export const WATER_PLANE_IN = 0.5;

// object-solids.ts SOLID_DEFAULT_CEILING_IN: the ceiling where no room covers the point.
const DEFAULT_CEILING_IN = 96;
// fireplaces/fireplace-symbol.ts: the drawn firebox depth when none is given, the masonry around it, the chimney sizes.
export const SOLID_FIREPLACE_DEPTH_IN = 20;
export const SOLID_FIREPLACE_WALL_IN = 8;
export const SOLID_FIREPLACE_CHIMNEY_IN = {
  masonry: { width: 24, depth: 16 },
  factory_built: { width: 14, depth: 14 },
} as const;

/** The phase 57 HVAC kinds (EZD-655) that get a box; the others have no 3D. */
export const FUEL_APPLIANCE_KINDS: readonly HvacKind[] = [
  'gas_furnace',
  'oil_furnace',
  'boiler',
  'gas_wall_furnace',
  'oil_wall_furnace',
  'unvented_gas_heater',
  'gas_unit_heater',
  'infrared_heater',
  'solid_fuel_stove',
  'fireplace_stove',
  'sauna_heater',
  'generator',
];

type Loose = { geometry?: Record<string, unknown>; attributes?: Record<string, unknown> };
const dataOf = (o: SolidSource) => (o.data ?? {}) as Loose;
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const pt = (v: unknown): Point | null => {
  const p = v as { x?: unknown; y?: unknown } | null | undefined;
  const x = num(p?.x);
  const y = num(p?.y);
  return x === null || y === null ? null : { x, y };
};
const ring = (v: unknown): Point[] | null => {
  if (!Array.isArray(v)) return null;
  const pts = v.map(pt);
  return pts.some((p) => p === null) ? null : (pts as Point[]);
};
const at = (o: Point, a: Point, u: number, b: Point, v: number): Point => ({
  x: o.x + a.x * u + b.x * v,
  y: o.y + a.y * u + b.y * v,
});
const lift = (p: Point, z: number): Vec3 => [p.x, p.y, z];
const box = (quad: readonly Point[], bottom: number, top: number): BeamBox => [
  ...quad.map((p) => lift(p, bottom)),
  ...quad.map((p) => lift(p, top)),
];
// A rectangle from `u0` to `u1` along `a` and `v0` to `v1` along `b`, from `o`.
const span = (o: Point, a: Point, u0: number, u1: number, b: Point, v0: number, v1: number) => [
  at(o, a, u0, b, v0),
  at(o, a, u1, b, v0),
  at(o, a, u1, b, v1),
  at(o, a, u0, b, v1),
];
const solid = (
  kind: ObjectSolid['kind'],
  boxes: BeamBox[],
  glass: BeamBox[] = [],
  slab: SolidSlab | null = null,
): ObjectSolid => ({ kind, finish: null, boxes, glass, slab });

function stairSolid(o: SolidSource): ObjectSolid | null {
  const { geometry: g = {}, attributes: a = {} } = dataOf(o);
  const p = pt(g.point);
  const axis = pt(g.axis);
  const width = num(a.width);
  const risers = num(a.riserCount);
  const rise = num(a.riserHeight);
  const tread = num(a.treadDepth);
  if (p === null || axis === null || width === null || risers === null || rise === null || tread === null)
    return null;
  // Every shape masses as a straight flight, as the plan draws it (assumptions EZD-645 "Winder and spiral plan symbol").
  const right = { x: axis.y, y: -axis.x };
  const boxes: BeamBox[] = [];
  for (let k = 1; k < risers; k++)
    boxes.push(box(span(p, axis, (k - 1) * tread, k * tread, right, -width / 2, width / 2), 0, k * rise));
  return solid('stair', boxes);
}

function guardSolid(o: SolidSource): ObjectSolid | null {
  const { geometry: g = {}, attributes: a = {} } = dataOf(o);
  const points = ring(g.points);
  const height = num(a.height);
  if (points === null || points.length < 2 || height === null) return null;
  const boxes: BeamBox[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const s = points[i]!;
    const e = points[i + 1]!;
    const length = Math.hypot(e.x - s.x, e.y - s.y);
    if (!(length > 0)) continue;
    const dir = { x: (e.x - s.x) / length, y: (e.y - s.y) / length };
    const n = { x: -dir.y, y: dir.x };
    const t = GUARD_PANEL_IN / 2;
    boxes.push(box(span(s, dir, 0, length, n, -t, t), 0, height));
  }
  return boxes.length === 0 ? null : solid('guard', boxes);
}

function rampSolid(o: SolidSource): ObjectSolid | null {
  const { geometry: g = {}, attributes: a = {} } = dataOf(o);
  const b = ring(g.boundary);
  const rise = num(a.rise);
  if (b === null || b.length !== 4 || rise === null) return null;
  // The top face's bottom-edge corners stay on the floor: a wedge.
  const tops = [0, 0, rise, rise];
  const wedge: BeamBox = [...b.map((p) => lift(p, 0)), ...b.map((p, i) => lift(p, tops[i]!))];
  return solid('ramp', [wedge]);
}

function loftSolid(o: SolidSource): ObjectSolid | null {
  const { geometry: g = {}, attributes: a = {} } = dataOf(o);
  const outer = ring(g.boundary);
  const below = num(a.clearHeightBelow);
  if (outer === null || outer.length < 3 || below === null) return null;
  return solid('loft', [], [], { outer, holes: [], bottom: below, top: below + LOFT_SLAB_IN });
}

function skylightSolid(o: SolidSource, ctx: SolidContext): ObjectSolid | null {
  const { geometry: g = {}, attributes: a = {} } = dataOf(o);
  const c = pt(g.center);
  const axis = pt(g.axis);
  const w = num(a.width);
  const d = num(a.depth);
  if (c === null || axis === null || w === null || d === null) return null;
  const n = { x: -axis.y, y: axis.x };
  const top = num(a.heightAboveFloor) ?? ctx.ceilingAt(c) ?? DEFAULT_CEILING_IN;
  const pane = box(span(c, axis, -w / 2, w / 2, n, -d / 2, d / 2), top - SKYLIGHT_PANE_IN, top);
  return solid('skylight', [], [pane]);
}

// The box filling a hosted opening, `thick` through, on its wall's centre line (the body between the wall's two
// faces); null when its host wall or its size cannot be read.
function openingPanel(
  o: SolidSource,
  byId: ReadonlyMap<string, SolidSource>,
  thick: (a: Record<string, unknown>) => number,
): BeamBox | null {
  const { geometry: g = {}, attributes: a = {} } = dataOf(o);
  const host = typeof g.hostWallId === 'string' ? byId.get(g.hostWallId.toLowerCase()) : undefined;
  if (host === undefined || host.type !== 'wall') return null;
  const hg = dataOf(host).geometry ?? {};
  const ha = dataOf(host).attributes ?? {};
  const s = pt(hg.start);
  const e = pt(hg.end);
  const c = pt(g.center);
  const width = num(a.width);
  const height = num(a.height);
  const sill = num(a.sillHeight) ?? 0;
  if (s === null || e === null || c === null || width === null || height === null) return null;
  const length = Math.hypot(e.x - s.x, e.y - s.y);
  if (!(length > 0)) return null;
  const along = { x: (e.x - s.x) / length, y: (e.y - s.y) / length };
  const left = { x: -along.y, y: along.x };
  const t = num(ha.thickness) ?? 0;
  // The left face is `leftBy` to the wall line's left (walls/wall.ts wallFaceOffsets), the body's centre t/2 inside it.
  const leftBy = ha.thicknessSide === 'right' ? 0 : ha.thicknessSide === 'left' ? t : t / 2;
  const middle = leftBy - t / 2;
  const u = (c.x - s.x) * along.x + (c.y - s.y) * along.y;
  const d = thick(a);
  return box(
    span(s, along, u - width / 2, u + width / 2, left, middle - d / 2, middle + d / 2),
    sill,
    sill + height,
  );
}

// The panel filling a garage door or glass block opening.
function openingSolid(o: SolidSource, byId: ReadonlyMap<string, SolidSource>): ObjectSolid | null {
  const { attributes: a = {} } = dataOf(o);
  const garage = a.kind === 'garage_door';
  const glassBlock = a.kind === 'window' && a.infill === 'glass_block';
  if (!garage && !glassBlock) return null;
  const panel = openingPanel(o, byId, (x) => {
    const unit = (x.glassBlockUnit as { thickness?: unknown } | null | undefined)?.thickness;
    return garage ? GARAGE_DOOR_PANEL_IN : (num(unit) ?? GLASS_BLOCK_DEFAULT_IN);
  });
  if (panel === null) return null;
  return garage ? solid('garage_door', [panel]) : solid('glass_block', [], [panel]);
}

/**
 * EZD-3042 (AC-EZD-3042-2; vault/build/assumptions/EZD-3042.md Open "Door and window meshes"): an ordinary door's
 * closed leaf, DOOR_LEAF_IN thick, or an ordinary window's see-through pane, WINDOW_PANE_IN thick, filling its
 * opening on the host wall's centre line from its sill to its sill plus height. Null for a garage door or a glass
 * block window (codeObjectSolid draws those) and for an opening it cannot read. Kept out of objectSolids, so the
 * other readers of the solids (the IFC export) are unchanged; the 3D scene asks for it per opening.
 */
export function openingLeafSolid(
  o: SolidSource,
  byId: ReadonlyMap<string, SolidSource>,
): ObjectSolid | null {
  if (o.type !== 'opening') return null;
  const { attributes: a = {} } = dataOf(o);
  const door = a.kind === 'door';
  const pane = a.kind === 'window' && a.infill !== 'glass_block';
  if (!door && !pane) return null;
  const panel = openingPanel(o, byId, () => (door ? DOOR_LEAF_IN : WINDOW_PANE_IN));
  if (panel === null) return null;
  return door ? solid('door', [panel]) : solid('window', [], [panel]);
}

function fireplaceSolid(o: SolidSource, ctx: SolidContext): ObjectSolid | null {
  const { geometry: g = {}, attributes: a = {} } = dataOf(o);
  const c = pt(g.center);
  const axis = pt(g.axis);
  const opening = num(a.openingWidth);
  if (c === null || axis === null || opening === null) return null;
  // As the plan symbol's frame: `axis` along the opening, its front the right of the axis, the back behind (v < 0).
  const front = { x: axis.y, y: -axis.x };
  const half = opening / 2;
  const back = (num(a.fireboxDepth) ?? SOLID_FIREPLACE_DEPTH_IN) + SOLID_FIREPLACE_WALL_IN;
  const w = half + SOLID_FIREPLACE_WALL_IN;
  const boxes = [box(span(c, axis, -w, w, front, -back, 0), 0, FIREPLACE_BOX_HEIGHT_IN)];
  const kind = a.chimney;
  if (kind === 'masonry' || kind === 'factory_built') {
    const size = SOLID_FIREPLACE_CHIMNEY_IN[kind];
    const quad = span(c, axis, -size.width / 2, size.width / 2, front, -back - size.depth, -back);
    const ceiling = ctx.ceilingAt(c) ?? DEFAULT_CEILING_IN;
    boxes.push(box(quad, 0, ceiling));
  }
  return solid('fireplace', boxes);
}

function applianceSolid(o: SolidSource): ObjectSolid | null {
  const { geometry: g = {}, attributes: a = {} } = dataOf(o);
  if (!FUEL_APPLIANCE_KINDS.includes(a.kind as HvacKind)) return null;
  const c = pt(g.center);
  const axis = pt(g.axis);
  const w = num(a.width);
  const d = num(a.depth);
  if (c === null || axis === null || w === null || d === null) return null;
  const n = { x: -axis.y, y: axis.x };
  return solid('appliance', [
    box(span(c, axis, -w / 2, w / 2, n, -d / 2, d / 2), 0, APPLIANCE_DISPLAY_HEIGHT_IN),
  ]);
}

function poolSolid(o: SolidSource): ObjectSolid | null {
  const { geometry: g = {}, attributes: a = {} } = dataOf(o);
  const outer = ring(g.boundary);
  if (outer === null || outer.length < 3) return null;
  const recess = a.kind === 'spa' ? POOL_RECESS_IN.spa : POOL_RECESS_IN.pool;
  // Settled "3D heights not in the model": recessed below the floor; the rim height (NE4 code data) is not read.
  return {
    ...solid('pool', [], [], { outer, holes: [], bottom: -recess, top: -WATER_PLANE_IN }),
    water: { outer, holes: [], bottom: -WATER_PLANE_IN, top: 0 },
  };
}

/** The types this file reads. */
export const CODE_SOLID_TYPES = [
  'stair',
  'guard',
  'ramp',
  'loft',
  'skylight',
  'opening',
  'fireplace',
  'hvac',
  'pool',
] as const;

/** The massing of one phase 57 object, or null when it has none (or cannot be read). */
export function codeObjectSolid(
  o: SolidSource,
  byId: ReadonlyMap<string, SolidSource>,
  ctx: SolidContext,
): ObjectSolid | null {
  switch (o.type) {
    case 'stair':
      return stairSolid(o);
    case 'guard':
      return guardSolid(o);
    case 'ramp':
      return rampSolid(o);
    case 'loft':
      return loftSolid(o);
    case 'skylight':
      return skylightSolid(o, ctx);
    case 'opening':
      return openingSolid(o, byId);
    case 'fireplace':
      return fireplaceSolid(o, ctx);
    case 'hvac':
      return applianceSolid(o);
    case 'pool':
      return poolSolid(o);
    default:
      return null;
  }
}

/** A glass block wall (EZD-652): one of its layers is glass block. The scene draws it in a translucent material. */
export function isGlassBlockWall(attributes: unknown): boolean {
  const layers = (attributes as { layers?: unknown } | null | undefined)?.layers;
  return (
    Array.isArray(layers) &&
    layers.some((l) => (l as { material?: unknown } | null)?.material === 'glass_block')
  );
}
