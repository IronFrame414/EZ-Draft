// EZD-1001c (phase-10.md EZD-1001c; S07 Data shown "Model geometry for the current model_version, finishes as
// textures"; AC-EZD-1001c-1; vault/build/assumptions/EZD-1001c.md Settled "Sizes the model doesn't hold", "Which field
// holds an object's finish"): the 3D solids of cabinets, countertops, fixtures, devices and tile showers, as boxes
// and one slab, with the catalog item that finishes each. The app's lazy 3D scene turns them into meshes.
// 11 Budgets (editor before its lazy parts 500 KB): this file is read only by the lazy 3D scene and imports types
// alone (and its sibling code-object-solids.ts, EZD-663, which also imports types alone), so it puts no module into
// the editor's first download. The few rules it shares with other modules (the
// cabinet rows' heights, the run's front side, the shower's sides, a device's usual height) are worked here from the
// same sources and pinned to those modules by object-solids.test.ts. EZD-3013: a hosted device's plan point is the
// one exception, read from electrical/device-place.ts; only lazy parts and workers import this module.
import { devicePlanPoint } from '../electrical/device-place';
import type { DeviceData, ModelObject } from '../schema';
import type { Point } from '../schema/common';
import type { FixtureKind } from '../schema/fixture';
import type { BeamBox, Vec3 } from './ceiling-mesh';
import { CODE_SOLID_TYPES, codeObjectSolid } from './code-object-solids';

/** What the solids read of a model object: its id, type and stored data. */
export type SolidSource = { id: string; type: string; data: unknown };

// EZD-663: the phase 57 code-rule objects (code-object-solids.ts); `appliance` is a fuel-burning appliance or generator.
export type SolidKind =
  | 'cabinet'
  | 'top'
  | 'fixture'
  | 'device'
  | 'shower'
  | 'stair'
  | 'guard'
  | 'ramp'
  | 'loft'
  | 'skylight'
  | 'garage_door'
  | 'glass_block'
  // EZD-3042: an ordinary door's leaf and window's pane (code-object-solids.ts openingLeafSolid).
  | 'door'
  | 'window'
  | 'fireplace'
  | 'appliance'
  | 'pool';

/** A flat slab: an outline with holes between two heights (a countertop with its cutouts). */
export type SolidSlab = { outer: Point[]; holes: Point[][]; bottom: number; top: number };

export type ObjectSolid = {
  kind: SolidKind;
  /** The catalog item whose finish the object takes; null for the generic material. */
  finish: string | null;
  boxes: BeamBox[];
  /** Shower glass, drawn see-through. */
  glass: BeamBox[];
  slab: SolidSlab | null;
  /** EZD-663: a pool's or spa's water plane, drawn see-through like the glass. */
  water?: SolidSlab;
};

// Board S04's height dimensions (cabinets/elevation.ts): a 1 1/2" countertop over the base boxes, an 18" gap, then
// the uppers; a top with no base box under it sits on 34 1/2" (S04 Height; code-check BASE_BOX_HEIGHT_IN).
export const SOLID_COUNTERTOP_THICKNESS_IN = 1.5;
export const SOLID_BACKSPLASH_GAP_IN = 18;
export const SOLID_BASE_BOX_HEIGHT_IN = 34.5;
// A ceiling device with no room over its point hangs at the default wall height (walls/wall.ts).
export const SOLID_DEFAULT_CEILING_IN = 96;

/**
 * Display only (Settled "Sizes the model doesn't hold"): the height of a fixture's box when it has no catalog item
 * with a height. One table; the elevations (EZD-707) read it too.
 */
export const FIXTURE_DISPLAY_HEIGHT_IN: Readonly<Record<FixtureKind, number>> = {
  toilet: 30,
  lavatory: 8,
  tub: 20,
  shower_prefab: 80,
  sink: 9,
  cooktop: 4,
  range: 36,
  hood: 12,
  refrigerator: 70,
  dishwasher: 34,
  disposal: 12,
  washer: 39,
  dryer: 39,
  water_heater: 60,
  shower_head: 4,
  shower_handle: 4,
  floor_drain: 0.5,
  // EZD-665: display only, a common appliance height until EZD-666 places them (assumptions EZD-665).
  microwave: 17,
  wall_oven: 29,
};

/** Display only: the underside of a fixture that does not stand on the floor, above the floor. */
export const FIXTURE_DISPLAY_BOTTOM_IN: Readonly<Partial<Record<FixtureKind, number>>> = {
  lavatory: 26,
  sink: 27.5,
  cooktop: 33,
  hood: 66,
  disposal: 15,
};

/** A device with no height typed (takeoff/counts.ts DEVICE_USUAL_HEIGHT_IN): its usual height, or the ceiling. */
export const SOLID_DEVICE_HEIGHT_IN: Readonly<Record<string, number | 'ceiling'>> = {
  smoke_detector: 'ceiling',
  co_detector: 'ceiling',
  smoke_co_detector: 'ceiling',
  recessed_light: 'ceiling',
  ceiling_fan: 'ceiling',
  speaker: 'ceiling',
  camera: 'ceiling',
  wifi_ap: 'ceiling',
  receptacle_duplex: 16,
  receptacle_240v: 16,
  switch_single: 48,
  switch_3way: 48,
  switch_dimmer: 48,
  data: 16,
  tv: 16,
  doorbell: 48,
  // EZD-665: as takeoff/counts.ts DEVICE_USUAL_HEIGHT_IN.
  ev_charger: 48,
  disconnect: 48,
  // EZD-3009: as takeoff/counts.ts DEVICE_USUAL_HEIGHT_IN.
  receptacle_gfci: 16,
  receptacle_dedicated: 16,
  receptacle_floor: 0,
  wall_sconce: 66,
  pendant: 'ceiling',
  ice_maker_box: 42,
};

// Display only: a wall device's plate, a ceiling device's body and a fan with no blade span (schema
// DEFAULT_FAN_BLADE_SPAN_IN), a niche's depth into its wall (fixtures/tile-shower.ts NICHE_DEPTH_IN), and the glass.
export const DEVICE_PLATE_IN = { width: 2.75, height: 4.5 } as const;
export const CEILING_DEVICE_IN = { width: 6, drop: 1.5 } as const;
export const SOLID_FAN_IN = { span: 52, drop: 12 } as const;
export const SOLID_NICHE_DEPTH_IN = 3.5;
export const SHOWER_GLASS_IN = { height: 76, thickness: 0.5 } as const;

const lower = (s: unknown) => String(s).toLowerCase();
const at = (o: Point, a: Point, u: number, b: Point, v: number): Point => ({
  x: o.x + a.x * u + b.x * v,
  y: o.y + a.y * u + b.y * v,
});
const lift = (p: Point, z: number): Vec3 => [p.x, p.y, z];

/** A box over a plan quad (corners in order) between two heights. */
export function quadBox(quad: readonly Point[], bottom: number, top: number): BeamBox {
  return [...quad.map((p) => lift(p, bottom)), ...quad.map((p) => lift(p, top))];
}

// A rectangle centred on `c`: `w` along `a`, `d` across it.
const rect = (c: Point, a: Point, w: number, d: number): Point[] => {
  const n = { x: -a.y, y: a.x };
  return [
    at(c, a, -w / 2, n, d / 2),
    at(c, a, w / 2, n, d / 2),
    at(c, a, w / 2, n, -d / 2),
    at(c, a, -w / 2, n, -d / 2),
  ];
};

const inRing = (p: Point, ring: readonly Point[]): boolean => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x)
      inside = !inside;
  }
  return inside;
};

const centroid = (pts: readonly Point[]): Point => ({
  x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
  y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
});

type Loose = {
  geometry?: Record<string, unknown>;
  level?: unknown;
  status?: unknown;
  attributes?: Record<string, unknown>;
};
const dataOf = (o: SolidSource) => (o.data ?? {}) as Loose;
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const pt = (v: unknown): Point | null => {
  const p = v as { x?: unknown; y?: unknown } | null | undefined;
  const x = num(p?.x);
  const y = num(p?.y);
  return x === null || y === null ? null : { x, y };
};

const MEMBER_TYPES = [
  'cabinet_box',
  'cabinet_filler',
  'cabinet_panel',
  'cabinet_corner',
  'cabinet_shelf',
];

/** A cabinet run member's plan outline and heights, with the base rows' tops for the countertops over them. */
type CabinetPlace = { id: string; outline: Point[]; bottom: number; top: number; counter: boolean };

// The run's front: the side of its axis away from the host wall's body; the axis's left side off every wall
// (countertops/trace.ts frontOf).
function runFront(start: Point, axis: Point, host: SolidSource | undefined): Point {
  const left = { x: -axis.y, y: axis.x };
  const g = host === undefined ? undefined : dataOf(host).geometry;
  const a = pt(g?.start);
  const b = pt(g?.end);
  if (host === undefined || a === null || b === null) return left;
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(length > 0)) return left;
  const attrs = dataOf(host).attributes ?? {};
  const t = num(attrs.thickness) ?? 0;
  const side = attrs.thicknessSide;
  // The body's centre line: the left face is `leftBy` to the wall's left, the right face `leftBy - t`.
  const leftBy = side === 'right' ? 0 : side === 'left' ? t : t / 2;
  const n = { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
  const centre = at({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, n, leftBy - t / 2, n, 0);
  const d = (centre.x - start.x) * left.x + (centre.y - start.y) * left.y;
  return d > 0 ? { x: -left.x, y: -left.y } : left;
}

// Each member's place, as cabinets/elevation.ts cabinetRunLayout stands them: widths end to end along the axis from
// the run's start; base boxes from the floor; uppers above the counter-height base boxes' top, the countertop and
// the gap (from the gap alone when the run has no counter-height base).
function cabinetPlaces(objects: readonly SolidSource[]): CabinetPlace[] {
  const byId = new Map(objects.map((o) => [lower(o.id), o]));
  const out: CabinetPlace[] = [];
  for (const run of objects) {
    if (run.type !== 'cabinet_run') continue;
    const g = dataOf(run).geometry ?? {};
    const start = pt(g.start);
    const axis = pt(g.axis);
    if (start === null || axis === null) continue;
    const host = typeof g.hostWallId === 'string' ? byId.get(lower(g.hostWallId)) : undefined;
    const front = runFront(start, axis, host?.type === 'wall' ? host : undefined);
    const rows = dataOf(run).attributes ?? {};
    const members = (row: unknown) =>
      (Array.isArray(row) ? row : [])
        .map((id) => byId.get(lower(id)))
        .filter((m): m is SolidSource => m !== undefined && MEMBER_TYPES.includes(m.type));
    const size = (m: SolidSource) => {
      const a = dataOf(m).attributes ?? {};
      return {
        width: num(a.width) ?? 0,
        depth: num(a.depth) ?? 0,
        height: num(a.height) ?? 0,
        tall: m.type === 'cabinet_box' && a.boxType === 'tall',
      };
    };
    const base = members(rows.base);
    const counter = base.map(size).filter((s) => !s.tall);
    const baseTop = counter.reduce((h, s) => Math.max(h, s.height), 0);
    const upperBottom =
      (counter.length > 0 ? baseTop + SOLID_COUNTERTOP_THICKNESS_IN : 0) + SOLID_BACKSPLASH_GAP_IN;
    const place = (list: SolidSource[], upper: boolean) => {
      let x = 0;
      for (const m of list) {
        const s = size(m);
        const bottom = upper ? upperBottom : 0;
        out.push({
          id: m.id,
          outline: [
            at(start, axis, x, front, 0),
            at(start, axis, x + s.width, front, 0),
            at(start, axis, x + s.width, front, s.depth),
            at(start, axis, x, front, s.depth),
          ],
          bottom,
          top: bottom + s.height,
          counter: !upper && !s.tall,
        });
        x += s.width;
      }
    };
    place(base, false);
    place(members(rows.upper), true);
  }
  return out;
}

// Side `i` of a shower footprint, with the unit normal pointing into the shower (fixtures/tile-shower.ts showerSide).
function showerSide(fp: readonly Point[], i: number) {
  const start = fp[i]!;
  const end = fp[(i + 1) % 4]!;
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  const dir = { x: (end.x - start.x) / length, y: (end.y - start.y) / length };
  const mid = { x: (fp[0]!.x + fp[2]!.x) / 2, y: (fp[0]!.y + fp[2]!.y) / 2 };
  let inward = { x: -dir.y, y: dir.x };
  if (inward.x * (mid.x - start.x) + inward.y * (mid.y - start.y) < 0)
    inward = { x: -inward.x, y: -inward.y };
  return { start, dir, inward, length };
}

// A strip along a shower side from `t0` to `t1`, between the insets `v0` and `v1` (into the shower; negative is into
// the wall).
const strip = (
  s: ReturnType<typeof showerSide>,
  t0: number,
  t1: number,
  v0: number,
  v1: number,
): Point[] => [
  at(s.start, s.dir, t0, s.inward, v0),
  at(s.start, s.dir, t1, s.inward, v0),
  at(s.start, s.dir, t1, s.inward, v1),
  at(s.start, s.dir, t0, s.inward, v1),
];

// EZD-226's curb (inside side 0), bench (against side 3, in the corner at footprint[3]), niches (centred on their
// side, set into the wall) and glass (end to end from each side's start, in list order).
function showerSolid(o: SolidSource): ObjectSolid | null {
  const fp = dataOf(o).geometry?.footprint;
  if (!Array.isArray(fp) || fp.length !== 4) return null;
  const ring = fp.map(pt);
  if (ring.some((p) => p === null)) return null;
  const footprint = ring as Point[];
  const a = dataOf(o).attributes ?? {};
  const boxes: BeamBox[] = [];
  const glass: BeamBox[] = [];
  const curb = a.curb as { height?: unknown; width?: unknown } | null | undefined;
  const curbHeight = num(curb?.height) ?? 0;
  const side0 = showerSide(footprint, 0);
  if (curb != null && curbHeight > 0)
    boxes.push(quadBox(strip(side0, 0, side0.length, 0, num(curb.width) ?? 0), 0, curbHeight));
  const bench = a.bench as { width?: unknown; depth?: unknown; height?: unknown } | null | undefined;
  if (bench != null) {
    const side3 = showerSide(footprint, 3);
    const w = num(bench.width) ?? 0;
    boxes.push(quadBox(strip(side3, 0, w, 0, num(bench.depth) ?? 0), 0, num(bench.height) ?? 0));
  }
  for (const n of Array.isArray(a.niches) ? (a.niches as Record<string, unknown>[]) : []) {
    const s = showerSide(footprint, num(n.side) ?? 0);
    const w = num(n.width) ?? 0;
    const from = (s.length - w) / 2;
    const bottom = num(n.bottomHeight) ?? 0;
    boxes.push(
      quadBox(
        strip(s, from, from + w, -SOLID_NICHE_DEPTH_IN, 0),
        bottom,
        bottom + (num(n.height) ?? 0),
      ),
    );
  }
  const used = [0, 0, 0, 0];
  for (const piece of Array.isArray(a.glass) ? (a.glass as Record<string, unknown>[]) : []) {
    const i = num(piece.side) ?? 0;
    const s = showerSide(footprint, i);
    const t = used[i] ?? 0;
    const length = num(piece.length) ?? 0;
    used[i] = t + length;
    // Glass on the curb's side stands on the curb.
    const bottom = i === 0 ? curbHeight : 0;
    glass.push(
      quadBox(
        strip(s, t, t + length, 0, SHOWER_GLASS_IN.thickness),
        bottom,
        bottom + SHOWER_GLASS_IN.height,
      ),
    );
  }
  return { kind: 'shower', finish: null, boxes, glass, slab: null };
}

export type SolidContext = {
  /** The ceiling height over a plan point; null where no room covers it. */
  ceilingAt(p: Point): number | null;
  /** A catalog item's height when it is known (Settled: a linked fixture's box is as high as its catalog item). */
  heightOf(catalogItemId: string): number | null;
};

/**
 * The solid of every cabinet run member, countertop piece, fixture, device and tile shower in `objects` (one floor's
 * objects, with the walls that host its cabinet runs and openings), and of every phase 57 code-rule object
 * (EZD-663, code-object-solids.ts), by object id. An object the solids cannot read is left out.
 */
export function objectSolids(
  objects: readonly SolidSource[],
  ctx: SolidContext,
): Map<string, ObjectSolid> {
  const out = new Map<string, ObjectSolid>();
  const byId = new Map(objects.map((o) => [lower(o.id), o]));
  const places = cabinetPlaces(objects);
  for (const c of places) {
    const m = byId.get(lower(c.id));
    if (m === undefined || !(c.top > c.bottom)) continue;
    out.set(m.id, {
      kind: 'cabinet',
      finish: str(dataOf(m).attributes?.catalogItemId),
      boxes: [quadBox(c.outline, c.bottom, c.top)],
      glass: [],
      slab: null,
    });
  }
  for (const o of objects) {
    const d = dataOf(o);
    const a = d.attributes ?? {};
    if (o.type === 'countertop_piece') {
      const raw = d.geometry?.outline;
      const outline = Array.isArray(raw) ? raw.map(pt) : [];
      const thickness = num(a.thickness);
      if (outline.length < 3 || outline.some((p) => p === null) || thickness === null) continue;
      const outer = outline as Point[];
      // The tallest counter-height base box under the piece (code-check pieceTop).
      let box = 0;
      for (const c of places) {
        const member = byId.get(lower(c.id));
        if (!c.counter || member === undefined || lower(dataOf(member).level) !== lower(d.level))
          continue;
        if (inRing(centroid(c.outline), outer)) box = Math.max(box, c.top);
      }
      const bottom = box > 0 ? box : SOLID_BASE_BOX_HEIGHT_IN;
      const holes: Point[][] = [];
      for (const cut of Array.isArray(a.cutouts) ? (a.cutouts as Record<string, unknown>[]) : []) {
        const center = pt(cut.center);
        const axis = pt(cut.axis);
        const w = num(cut.width);
        const dep = num(cut.depth);
        if (center !== null && axis !== null && w !== null && dep !== null)
          holes.push(rect(center, axis, w, dep));
      }
      out.set(o.id, {
        kind: 'top',
        finish: str(a.materialItemId),
        boxes: [],
        glass: [],
        slab: { outer, holes, bottom, top: bottom + thickness },
      });
    } else if (o.type === 'fixture') {
      const center = pt(d.geometry?.center);
      const axis = pt(d.geometry?.axis);
      const w = num(a.width);
      const dep = num(a.depth);
      const kind = a.kind as FixtureKind;
      // EZD-663 (AC-EZD-663-2): a floor drain has no 3D.
      if (kind === 'floor_drain') continue;
      const own = FIXTURE_DISPLAY_HEIGHT_IN[kind];
      if (center === null || axis === null || w === null || dep === null || own === undefined)
        continue;
      const finish = str(a.catalogItemId);
      const height = (finish === null ? null : ctx.heightOf(finish)) ?? own;
      // A wall fixture (a shower head or handle) is centred on its stored height.
      const mount = num(a.height);
      const bottom = mount !== null ? mount - height / 2 : (FIXTURE_DISPLAY_BOTTOM_IN[kind] ?? 0);
      out.set(o.id, {
        kind: 'fixture',
        finish,
        boxes: [quadBox(rect(center, axis, w, dep), bottom, bottom + height)],
        glass: [],
        slab: null,
      });
    } else if (o.type === 'device') {
      // EZD-3013: a wall or run-side device stands at the plan point worked out from its host (devicePlanPoint), its
      // plate at the host's height; a floor, ceiling or unhosted device at its stored point.
      const host = (d.geometry as { host?: { kind?: unknown; height?: unknown } } | undefined)?.host;
      const hosted = host?.kind === 'wall' || host?.kind === 'run_side';
      const point = hosted
        ? devicePlanPoint(o as unknown as { data: DeviceData }, objects as unknown as readonly ModelObject[])
        : pt(d.geometry?.point);
      const usual = SOLID_DEVICE_HEIGHT_IN[String(a.kind)];
      if (point === null || usual === undefined) continue;
      const east = { x: 1, y: 0 };
      let box: BeamBox;
      if (usual === 'ceiling') {
        // Lights and detectors hang from the ceiling surface above their point.
        const ceiling = ctx.ceilingAt(point) ?? SOLID_DEFAULT_CEILING_IN;
        const fan = a.kind === 'ceiling_fan';
        const span = fan ? (num(a.bladeSpan) ?? SOLID_FAN_IN.span) : CEILING_DEVICE_IN.width;
        const drop = fan ? SOLID_FAN_IN.drop : CEILING_DEVICE_IN.drop;
        box = quadBox(rect(point, east, span, span), ceiling - drop, ceiling);
      } else {
        // A wall device's plate is centred on its stored height, or its usual one.
        const h = (hosted ? num(host?.height) : null) ?? num(a.height) ?? usual;
        const p = DEVICE_PLATE_IN;
        box = quadBox(rect(point, east, p.width, p.width), h - p.height / 2, h + p.height / 2);
      }
      out.set(o.id, {
        kind: 'device',
        finish: str(a.catalogItemId),
        boxes: [box],
        glass: [],
        slab: null,
      });
    } else if (o.type === 'tile_shower') {
      const s = showerSolid(o);
      if (s !== null) out.set(o.id, s);
    } else if ((CODE_SOLID_TYPES as readonly string[]).includes(o.type)) {
      const s = codeObjectSolid(o, byId, ctx);
      if (s !== null) out.set(o.id, s);
    }
  }
  return out;
}
