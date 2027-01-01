// EZD-1611a (09i Takeoff rules, formulas table; S19 Takeoff; S15d Decision 6; Q-0697 03; 13a P3; 13b R8;
// vault/build/assumptions/EZD-1611a.md): the room-finish takeoff from the working model, by room and trade: floor and
// wall tile SF and boxes (tile showers included), drywall SF and sheets, paint SF and gallons (walls and ceilings),
// base trim and casing LF. EZD-3097 (audit decision 7 "Takeoff counts every non-demo wall"; "new work only" stays as
// a view option): in the `all` scope (the default) every object that is not Demo is counted; in the `new` scope only
// New objects are counted and Existing walls and rooms are used to measure. Demolished objects are never counted. Every number the formulas name comes in through `TakeoffSettings` (the effective
// Defaults); a waste factor the owner has not entered is null, and the lines it feeds keep their quantity with no total
// and no order count ("Set in Defaults"), never 0%. Lengths are model inches, areas are summed in square inches and
// turned into SF or LF once; SF and LF round up to 0.1 (EZD-3098: floor area and flooring to the nearest 0.1), boxes, sheets and gallons up to whole units. Object types and
// kinds the takeoff does not read give no line and no error. Pure: no DOM, no Node API.
// EZD-3099 (2.5D build spec "Takeoff > Finish and fixture quantities": "Wall area, gross: inside length x height for
// each non-demo wall face", "Openings: width x height of each opening", "Drywall and paint, net: gross wall area less
// openings"; AC-EZD-3099-1 to -4; vault/build/assumptions/EZD-3099.md): three lines per counted room, to the nearest
// 0.1 SF, measured from every non-demo wall face along the room's outline (the overlap of each outline edge with the
// face, so a wall split into a demo and a kept part counts only the kept part; a wall between two rooms gives one face
// to each). Paint walls now deducts every opening, whatever its size (the 20 SF rule is removed).
import { cabinetRunRowPlaces, cabinetRunViewsByLevel } from '../cabinets/run-view';
import { cabinetsOnWall } from '../cabinets/hosting';
import { zoneSpans } from '../cabinets/zones';
import { NICHE_DEPTH_IN, frameToWorld, showerFrame, showerSide } from '../fixtures/tile-shower';
import { outlineAreaSqIn, pointInRing } from '../rooms/area';
import { ceilingAreaSqIn } from '../ceiling/area';
import { cabinetFloorFootprints } from './floor-footprints';
import type { ModelObject, Point } from '../schema';
import { DEFAULT_WALL_TILE_HEIGHT, type TilePattern } from '../schema/tile-layout';
import { wallFaceLines, wallLength } from '../walls/wall';

export type TakeoffWasteMaterial = 'tile' | 'drywall' | 'paint' | 'trim';
// EZD-3110: a line's waste material; plank flooring reads its waste from `plankWaste`, not `waste`.
export type TakeoffLineWasteMaterial = TakeoffWasteMaterial | 'plank';

export type TakeoffSettings = {
  // Percent per material (Defaults "Waste factors"), null when the owner has not entered it.
  waste: Readonly<Record<TakeoffWasteMaterial, number | null>>;
  // Extra percent per tile pattern (Defaults "Pattern adjustment"), null when not entered.
  pattern: Readonly<Record<TilePattern, number | null>>;
  // Defaults "Tile box coverage": SF per box (formulas table: 10 SF when the item has none).
  tileBoxSqFt: number;
  // EZD-2179 (09i Floor tile "Boxes = SF / the catalog item's coverage per box"): SF per box of each catalog item that
  // has one (install_specs.boxCoverage), by lower-case item id. A tile line whose finish item is here divides by the
  // item's coverage; a line with no item, or an item with none, uses `tileBoxSqFt`.
  tileBoxSqFtByItem?: Readonly<Record<string, number>>;
  // Defaults "Drywall sheet": SF of one sheet (4 x 8 = 32 SF).
  drywallSheetSqFt: number;
  // Defaults "Paint coats" and "Paint coverage" (2 coats; 350 SF per gallon).
  paintCoats: number;
  paintSqFtPerGallon: number;
  // EZD-3106 (2.5D build spec "Takeoff > Building materials": "Waste factors and spacings are editable defaults in
  // settings"): Defaults "LVP" waste (plank flooring, default 10%) and "Tile on a diagonal" (floor tile laid on a
  // diagonal, default 15%), null when not entered, and the stud spacing on center in inches (default 16). Read by the
  // building material lines (EZD-3108 studs, EZD-3110 flooring material); left out, they read as not entered and 16".
  plankWaste?: number | null;
  tileDiagonalWaste?: number | null;
  studSpacingIn?: number;
  // EZD-3109 (2.5D build spec "Takeoff > Building materials": "Headers: one per opening in new walls, sized by opening
  // width from a header table"): the Defaults header table, rows "openings up to `width` inches take header `size`",
  // in rising width. Left out or empty, every header reads as not set.
  headerTable?: readonly HeaderTableRow[];
};

export type HeaderTableRow = { readonly width: number; readonly size: string };

export const TAKEOFF_ITEMS = [
  // EZD-3098: the room's floor area and its flooring (the floor less floor-standing cabinet footprints).
  'floor_area',
  'flooring',
  // EZD-3103: the room's ceiling area, sloped for vaults.
  'ceiling_area',
  // EZD-3099: gross wall area, openings, and net drywall and paint.
  'wall_gross',
  'openings',
  'wall_net',
  // EZD-3110: the flooring material to order (a building material, after the measured quantities), the flooring plus
  // waste by type (plank or tile).
  'flooring_material',
  'floor_tile',
  'wall_tile',
  'drywall',
  'paint_walls',
  'paint_ceiling',
  'base_trim',
  'casing',
] as const;
export type TakeoffItem = (typeof TAKEOFF_ITEMS)[number];
export type TakeoffTrade = 'flooring' | 'tile' | 'drywall' | 'paint' | 'trim' | 'ceiling';

export const TAKEOFF_TRADE: Readonly<Record<TakeoffItem, TakeoffTrade>> = {
  floor_area: 'flooring',
  flooring: 'flooring',
  flooring_material: 'flooring',
  ceiling_area: 'ceiling',
  wall_gross: 'drywall',
  openings: 'drywall',
  wall_net: 'drywall',
  floor_tile: 'tile',
  wall_tile: 'tile',
  drywall: 'drywall',
  paint_walls: 'paint',
  paint_ceiling: 'paint',
  base_trim: 'trim',
  casing: 'trim',
};

export type TakeoffLine = {
  // The room the line is in; null for "Not in a room".
  roomId: string | null;
  roomName: string | null;
  trade: TakeoffTrade;
  item: TakeoffItem;
  unit: 'SF' | 'LF';
  // The measured quantity before waste, up to 0.1.
  qty: number;
  // The waste the formula uses: null when it uses none (casing); pct null when the owner has not entered it.
  waste: { material: TakeoffLineWasteMaterial; pct: number | null } | null;
  // The quantity with waste, up to 0.1; null when the waste is not entered.
  total: number | null;
  // The order count (boxes, sheets, gallons), whole; value null when its waste is not entered.
  count: { unit: 'boxes' | 'sheets' | 'gallons'; value: number | null } | null;
  // The objects the line is measured from (EZD-1613 highlights them).
  sourceIds: string[];
};

const SQ_IN_PER_SQ_FT = 144;
const IN_PER_FT = 12;
// How far off a wall face a room edge may sit and still be on it.
const ON_FACE_IN = 0.01;
// Float noise below this share of a value does not push it up to the next step.
const ROUND_MARGIN = 1e-9;

function roundUpTo(x: number, stepsPerUnit: number): number {
  const n = x * stepsPerUnit;
  const up = Math.ceil(n - ROUND_MARGIN * Math.max(1, Math.abs(n)));
  return up === 0 ? 0 : up / stepsPerUnit;
}
// Up to a whole unit (boxes, sheets, gallons), and up to 0.1 (SF, LF).
export const roundUpWhole = (x: number): number => roundUpTo(x, 1);
export const roundUpTenth = (x: number): number => roundUpTo(x, 10);
// EZD-3098 (ticket: the quantity lines the 2.5D takeoff tickets add round to the nearest 0.1, as the spec's expected
// numbers need): to the nearest 0.1, a half up; float noise below ROUND_MARGIN does not cross the half.
export function roundTenth(x: number): number {
  const n = x * 10;
  const r = Math.floor(n + 0.5 + ROUND_MARGIN * Math.max(1, Math.abs(n)));
  return r === 0 ? 0 : r / 10;
}

type Wall = Extract<ModelObject, { type: 'wall' }>;
type Opening = Extract<ModelObject, { type: 'opening' }>;
type Room = Extract<ModelObject, { type: 'room' }>;
type TileShower = Extract<ModelObject, { type: 'tile_shower' }>;
type TileLayout = Extract<ModelObject, { type: 'tile_layout' }>;
type Side = 'left' | 'right';

// One edge of a room outline and the wall face it lies on, if any, with the openings along it.
type RoomEdge = {
  a: Point;
  b: Point;
  length: number;
  face: { wall: Wall; side: Side } | null;
  openings: Opening[];
};

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const isNew = (o: { data: { status: string } }) => o.data.status === 'new';
const notDemo = (o: { data: { status: string } }) => o.data.status !== 'demo';

// EZD-3097: which objects the takeoff counts. `all` (the default): every object that is not Demo; `new`: New objects
// only (the rule before EZD-3097). Demo is never counted in either.
export const TAKEOFF_SCOPES = ['all', 'new'] as const;
export type TakeoffScope = (typeof TAKEOFF_SCOPES)[number];
export type TakeoffOptions = { readonly scope?: TakeoffScope };
type Counted = (o: { data: { status: string } }) => boolean;
export const takeoffCounted = (opts: TakeoffOptions = {}): Counted =>
  opts.scope === 'new' ? isNew : notDemo;

function project(p: Point, a: Point, b: Point): { t: number; off: number } | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return null;
  return {
    t: ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2,
    off: Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / Math.sqrt(len2),
  };
}

function onSegment(p: Point, a: Point, b: Point): boolean {
  const r = project(p, a, b);
  return r !== null && r.t >= 0 && r.t <= 1 && r.off <= ON_FACE_IN;
}

function roomEdges(room: Room, walls: readonly Wall[], openings: readonly Opening[]): RoomEdge[] {
  const ring = room.data.geometry.boundary;
  return ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    let face: RoomEdge['face'] = null;
    for (const wall of walls) {
      const lines = wallFaceLines(wall.data);
      const side = (['left', 'right'] as const).find((s) =>
        onSegment(mid, lines[s].start, lines[s].end),
      );
      if (side !== undefined) {
        face = { wall, side };
        break;
      }
    }
    const host = face?.wall.id ?? null;
    const on =
      host === null
        ? []
        : openings.filter((o) => {
            const h = o.data.geometry.hostWallId;
            const r = project(o.data.geometry.center, a, b);
            return h !== null && same(h, host) && r !== null && r.t > 0 && r.t < 1;
          });
    return { a, b, length: Math.hypot(b.x - a.x, b.y - a.y), face, openings: on };
  });
}

// EZD-3099: the part of a room outline edge that lies on one face of a non-demo wall, and the openings in that part.
// EZD-3100: also the face it is on and the piece's span along that face line, in inches from the face line's start (as
// a hosted cabinet's offset, walls/frame pointAtOffset).
export type FacePiece = {
  wall: Wall;
  side: Side;
  length: number;
  openings: Opening[];
  span: readonly [number, number];
};

// For each outline edge and each wall on the room's level, the overlap of the edge with the wall face along it (both
// face ends within ON_FACE_IN of the edge's line). An opening is in a piece when it is hosted on the wall and its
// centre (on the wall's stored line, so within the wall's thickness of the face) falls inside the overlap.
// EZD-3105: also read by the demo lines (demo.ts).
export function roomFacePieces(
  room: Room,
  walls: readonly Wall[],
  openings: readonly Opening[],
): FacePiece[] {
  const ring = room.data.geometry.boundary;
  const out: FacePiece[] = [];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len <= ON_FACE_IN) return;
    for (const wall of walls) {
      if (!same(wall.data.level, room.data.level)) continue;
      const lines = wallFaceLines(wall.data);
      for (const side of ['left', 'right'] as const) {
        const p = project(lines[side].start, a, b);
        const q = project(lines[side].end, a, b);
        if (p === null || q === null || p.off > ON_FACE_IN || q.off > ON_FACE_IN) continue;
        const lo = Math.max(0, Math.min(p.t, q.t));
        const hi = Math.min(1, Math.max(p.t, q.t));
        if ((hi - lo) * len <= ON_FACE_IN) continue;
        const reach = wall.data.attributes.thickness + ON_FACE_IN;
        const on = openings.filter((o) => {
          const h = o.data.geometry.hostWallId;
          const r = project(o.data.geometry.center, a, b);
          return (
            h !== null && same(h, wall.id) && r !== null && r.t > lo && r.t < hi && r.off <= reach
          );
        });
        const s0 = lines[side].start;
        const fl = Math.hypot(lines[side].end.x - s0.x, lines[side].end.y - s0.y);
        const along = (t: number) =>
          fl === 0
            ? 0
            : ((a.x + (b.x - a.x) * t - s0.x) * (lines[side].end.x - s0.x) +
                (a.y + (b.y - a.y) * t - s0.y) * (lines[side].end.y - s0.y)) /
              fl;
        const u0 = along(lo);
        const u1 = along(hi);
        out.push({
          wall,
          side,
          length: (hi - lo) * len,
          openings: on,
          span: [Math.min(u0, u1), Math.max(u0, u1)],
        });
        break;
      }
    }
  });
  return out;
}

// The opening's area inside the band from the floor to `height`.
function openingAreaBelow(o: Opening, height: number): number {
  const { width, height: h, sillHeight } = o.data.attributes;
  return width * Math.max(0, Math.min(sillHeight + h, height) - Math.max(sillHeight, 0));
}

type Placed = { id: string; at: Point; areaSqIn: number; counted: boolean };

// The base-row cabinet boxes, each at the middle of its footprint (its depth runs off the run line to the side that
// is inside a room). EZD-3012b: each base-row member stands at its x in the run view (cabinetRunRowPlaces): a hosted
// member at its offset, gaps kept; a member with no host just after the one before it in the run's list.
function baseBoxFootprints(
  objects: readonly ModelObject[],
  rooms: readonly Room[],
  counted: Counted,
): Placed[] {
  const inRoom = (p: Point) => rooms.some((r) => pointInRing(p, r.data.geometry.boundary));
  const viewsOn = cabinetRunViewsByLevel(objects);
  const out: Placed[] = [];
  for (const run of objects) {
    if (run.type !== 'cabinet_run') continue;
    const { start, axis } = run.data.geometry;
    const views = viewsOn(run.data.level);
    for (const { member: m, x } of cabinetRunRowPlaces(run, 'base', objects, views)) {
      const { width, depth } = m.data.attributes;
      const s = x + width / 2;
      if (m.type !== 'cabinet_box' || !notDemo(m)) continue;
      const mid = { x: start.x + axis.x * s, y: start.y + axis.y * s };
      const left = { x: mid.x - (axis.y * depth) / 2, y: mid.y + (axis.x * depth) / 2 };
      const right = { x: mid.x + (axis.y * depth) / 2, y: mid.y - (axis.x * depth) / 2 };
      out.push({
        id: m.id,
        at: inRoom(left) ? left : right,
        areaSqIn: width * depth,
        counted: counted(m),
      });
    }
  }
  return out;
}

function tubFootprints(objects: readonly ModelObject[], counted: Counted): Placed[] {
  return objects.flatMap((o) =>
    o.type === 'fixture' && o.data.attributes.kind === 'tub' && notDemo(o)
      ? [
          {
            id: o.id,
            at: o.data.geometry.center,
            areaSqIn: o.data.attributes.width * o.data.attributes.depth,
            counted: counted(o),
          },
        ]
      : [],
  );
}

function showerCentre(s: TileShower): Point {
  const f = showerFrame(s.data.geometry.footprint);
  return frameToWorld(f, { x: f.width / 2, y: f.depth / 2 });
}

// A tile shower's tiled faces in square inches (09i Wall tile "A tile shower adds its walls, niche faces, bench and
// curb"). Side 0 is the front (curb, glass or open entry) and has no wall; sides 1-3 are tiled to the wall tile height
// less any glass on them. A niche adds its four returns (its back replaces the opening); a bench adds its top, front
// and open end and covers the walls behind it; a curb adds its top and both faces.
export function tileShowerFacesSqIn(s: TileShower, tileHeight = DEFAULT_WALL_TILE_HEIGHT): number {
  const a = s.data.attributes;
  const fp = s.data.geometry.footprint;
  const glass = [0, 0, 0, 0];
  for (const g of a.glass) glass[g.side] = (glass[g.side] ?? 0) + g.length;
  let area = 0;
  for (let side = 1; side < 4; side++) {
    area += Math.max(0, showerSide(fp, side).length - (glass[side] ?? 0)) * tileHeight;
  }
  for (const n of a.niches) area += 2 * (n.width + n.height) * NICHE_DEPTH_IN;
  if (a.bench !== null) {
    const { width, depth, height } = a.bench;
    area += width * depth + width * height + depth * height;
    area -= Math.min(height, tileHeight) * (width + depth);
  }
  if (a.curb !== null) area += showerSide(fp, 0).length * (a.curb.width + 2 * a.curb.height);
  return area;
}

type LineRoom = { id: string; name: string } | null;
type Waste = { material: TakeoffLineWasteMaterial; pct: number | null } | null;
type Count = { unit: 'boxes' | 'sheets' | 'gallons'; per: number } | null;

// One line from its measured amount (SF or LF); the total and the count carry the waste.
function line(
  room: LineRoom,
  item: TakeoffItem,
  amount: number,
  waste: Waste,
  count: Count,
  sourceIds: Iterable<string>,
  // EZD-3100: the lines of the 2.5D takeoff tickets round to the nearest 0.1 (roundTenth); the others up.
  round: (x: number) => number = roundUpTenth,
): TakeoffLine {
  const pct = waste === null ? 0 : waste.pct;
  const withWaste = pct === null ? null : (amount * (100 + pct)) / 100;
  return {
    roomId: room?.id ?? null,
    roomName: room?.name ?? null,
    trade: TAKEOFF_TRADE[item],
    item,
    unit: item === 'base_trim' || item === 'casing' ? 'LF' : 'SF',
    qty: round(amount),
    waste,
    total: withWaste === null ? null : round(withWaste),
    count:
      count === null
        ? null
        : {
            unit: count.unit,
            value: withWaste === null ? null : roundUpWhole(withWaste / count.per),
          },
    sourceIds: [...sourceIds],
  };
}

// EZD-3098: a line already rounded, with no waste and no order count (its total is its quantity).
function flatLine(
  room: LineRoom,
  item: TakeoffItem,
  qty: number,
  sourceIds: readonly string[],
): TakeoffLine {
  return {
    roomId: room?.id ?? null,
    roomName: room?.name ?? null,
    trade: TAKEOFF_TRADE[item],
    item,
    unit: 'SF',
    qty,
    waste: null,
    total: qty,
    count: null,
    sourceIds: [...sourceIds],
  };
}

type Acc = { amount: number; ids: string[] };
const addTo = <K>(map: Map<K, Acc>, key: K, amount: number, ids: readonly string[]) => {
  const acc = map.get(key) ?? { amount: 0, ids: [] };
  acc.amount += amount;
  for (const id of ids) if (!acc.ids.includes(id)) acc.ids.push(id);
  map.set(key, acc);
};

export function roomFinishTakeoff(
  objects: readonly ModelObject[],
  settings: TakeoffSettings,
  opts: TakeoffOptions = {},
): TakeoffLine[] {
  const counted = takeoffCounted(opts);
  const walls = objects.filter((o): o is Wall => o.type === 'wall' && notDemo(o));
  // Doors and windows only: any other opening kind is not read at all (a later ticket adds its kind).
  const openings = objects.filter(
    (o): o is Opening =>
      o.type === 'opening' &&
      notDemo(o) &&
      (o.data.attributes.kind === 'door' || o.data.attributes.kind === 'window'),
  );
  const rooms = objects.filter((o): o is Room => o.type === 'room' && notDemo(o));
  // EZD-3026: a room line closes a room but is not a wall face, so base trim (EZD-3100: read from wall faces only)
  // takes nothing along one.
  const layouts = objects.filter((o): o is TileLayout => o.type === 'tile_layout' && counted(o));
  const showers = objects.filter((o): o is TileShower => o.type === 'tile_shower' && counted(o));
  const footprints = [
    ...baseBoxFootprints(objects, rooms, counted),
    ...tubFootprints(objects, counted),
  ];
  const edgesOf = new Map(rooms.map((r) => [r, roomEdges(r, walls, openings)]));
  const ring = (r: Room) => r.data.geometry.boundary;
  const edges = (r: Room) => edgesOf.get(r)!;
  const lineRoom = (r: Room | null): LineRoom =>
    r === null ? null : { id: r.id, name: r.data.attributes.name };
  const roomAt = (p: Point, level?: string) =>
    rooms.find(
      (r) => (level === undefined || same(r.data.level, level)) && pointInRing(p, ring(r)),
    ) ?? null;
  const onFace = (r: Room, wallId: string, side?: Side) =>
    edges(r).some(
      (e) =>
        e.face !== null &&
        same(e.face.wall.id, wallId) &&
        (side === undefined || e.face.side === side),
    );
  // A wall or an opening goes to the first room (model order) whose outline runs along it.
  const wallRoom = (w: Wall) => rooms.find((r) => onFace(r, w.id)) ?? null;
  const openingRooms = (o: Opening) =>
    rooms.filter((r) => edges(r).some((e) => e.openings.includes(o)));

  // A room has work when it is counted (New, or in the all scope any room not Demo), it holds a counted object, or its
  // outline runs along a counted wall or a wall with a counted opening.
  const wallsWithCountedOpening = new Set(
    openings
      .filter(counted)
      .flatMap((o) =>
        o.data.geometry.hostWallId === null ? [] : [o.data.geometry.hostWallId.toLowerCase()],
      ),
  );
  const workIn = new Set<Room>();
  for (const r of rooms) {
    const inside = (p: Point) => pointInRing(p, ring(r));
    const holds =
      objects.some((o) => o.type === 'fixture' && counted(o) && inside(o.data.geometry.center)) ||
      showers.some((s) => inside(showerCentre(s))) ||
      layouts.some((t) => {
        const h = t.data.geometry.host;
        return h.kind === 'floor' ? same(h.roomId, r.id) : onFace(r, h.wallId, h.side);
      }) ||
      footprints.some((f) => f.counted && inside(f.at));
    const alongCounted = edges(r).some(
      (e) =>
        e.face !== null &&
        (counted(e.face.wall) || wallsWithCountedOpening.has(e.face.wall.id.toLowerCase())),
    );
    if (counted(r) || holds || alongCounted) workIn.add(r);
  }

  const perRoom = new Map<Room | null, TakeoffLine[]>();
  const push = (r: Room | null, l: TakeoffLine) => perRoom.set(r, [...(perRoom.get(r) ?? []), l]);
  const tileWaste = (pattern: TilePattern): Waste => {
    const base = settings.waste.tile;
    const extra = settings.pattern[pattern];
    return { material: 'tile', pct: base === null || extra === null ? null : base + extra };
  };
  // EZD-2179: the finish item of a tile layout's host (a floor layout: its room's floor finish; a wall layout: the
  // finish of the face it is on); its coverage per box, else the Defaults "Tile box coverage".
  const boxesFor = (itemId: string | null | undefined): Count => {
    const own =
      typeof itemId === 'string' ? settings.tileBoxSqFtByItem?.[itemId.toLowerCase()] : undefined;
    const per =
      typeof own === 'number' && Number.isFinite(own) && own > 0 ? own : settings.tileBoxSqFt;
    return { unit: 'boxes', per };
  };
  const boxes = boxesFor(null);

  // EZD-3098: floor area, the room outline's area (the outline is the inside faces, audit decision 1, so this is the
  // inside area); and flooring, the floor area less the plan footprint (width x depth) of every non-demo base, tall,
  // island, peninsula and appliance-space cabinet box standing in the room (wall cabinets take nothing off), whatever
  // the scope, as existing walls still measure. Each is to the nearest 0.1 SF, and flooring is the floor area line
  // less the footprints to 0.1 SF, so the two lines and their difference read alike (vault/build/assumptions/
  // EZD-3098.md). A line for every counted room (all scope: every room not Demo; new scope: New rooms). No waste.
  const standing = cabinetFloorFootprints(objects);
  const ceilingSqIn = (r: Room) => ceilingAreaSqIn(r, objects);
  for (const r of rooms) {
    if (!counted(r)) continue;
    const floorSf = roundTenth(outlineAreaSqIn(ring(r)) / SQ_IN_PER_SQ_FT);
    const on = standing.filter(
      (f) => same(f.level, r.data.level) && roomAt(f.at, r.data.level) === r,
    );
    const offSf = roundTenth(on.reduce((s, f) => s + f.areaSqIn, 0) / SQ_IN_PER_SQ_FT);
    const flooringSf = roundTenth(Math.max(0, floorSf - offSf));
    push(r, flatLine(lineRoom(r), 'floor_area', floorSf, [r.id]));
    push(r, flatLine(lineRoom(r), 'flooring', flooringSf, [r.id, ...on.map((f) => f.id)]));
    // EZD-3110 (2.5D build spec "Takeoff > Building materials": "Flooring material: flooring area plus waste by type
    // (default 10% plank, 15% tile on a diagonal)"): the flooring line's SF x (1 + waste), to the nearest 0.1 SF. A room
    // with a floor tile layout is tile: a diagonal layout takes the "Tile on a diagonal" waste, any other pattern the
    // tile waste plus its pattern adjustment, as the floor tile line does; a room with none is plank ("LVP" waste). A
    // waste not entered leaves the line with no total. No order count (the floor tile line keeps the boxes).
    const tile = layouts.find(
      (t) => t.data.geometry.host.kind === 'floor' && same(t.data.geometry.host.roomId, r.id),
    );
    const materialWaste: Waste =
      tile === undefined
        ? { material: 'plank', pct: settings.plankWaste ?? null }
        : tile.data.attributes.pattern === 'diagonal'
          ? { material: 'tile', pct: settings.tileDiagonalWaste ?? null }
          : tileWaste(tile.data.attributes.pattern);
    push(
      r,
      line(
        lineRoom(r),
        'flooring_material',
        flooringSf,
        materialWaste,
        null,
        [r.id, ...(tile === undefined ? [] : [tile.id]), ...on.map((f) => f.id)],
        roundTenth,
      ),
    );
    // EZD-3103: the ceiling area, the floor area for a flat, soffit or tray ceiling and the sloped planes' area for a
    // vault (ceiling/area.ts), to the nearest 0.1 SF, no waste.
    push(
      r,
      flatLine(lineRoom(r), 'ceiling_area', roundTenth(ceilingSqIn(r) / SQ_IN_PER_SQ_FT), [r.id]),
    );
  }

  // EZD-3099: gross wall area (each piece's length x its wall's height), openings (width x height of every non-demo
  // door, window and cased opening on those pieces, each once) and net drywall and paint (gross less openings, from
  // square inches), each to the nearest 0.1 SF, for every counted room. Every non-demo face measures, whatever the
  // scope, as with the floor lines. No waste.
  const wallOpenings = objects.filter(
    (o): o is Opening =>
      o.type === 'opening' &&
      notDemo(o) &&
      (o.data.attributes.kind === 'door' ||
        o.data.attributes.kind === 'window' ||
        o.data.attributes.kind === 'cased_opening'),
  );
  // EZD-3107: in the all scope, each room's drywall is its net wall area (below) plus its ceiling area.
  const allScopeDry = new Map<Room, Acc>();
  // EZD-3110: each room's net wall area and its sources, which paint walls reads in the all scope.
  const netWall = new Map<Room, Acc>();
  for (const r of rooms) {
    if (!counted(r)) continue;
    const pieces = roomFacePieces(r, walls, wallOpenings);
    const wallIds: string[] = [];
    const cut: Opening[] = [];
    let grossSqIn = 0;
    for (const piece of pieces) {
      grossSqIn += piece.length * piece.wall.data.attributes.height;
      if (!wallIds.includes(piece.wall.id)) wallIds.push(piece.wall.id);
      for (const o of piece.openings) if (!cut.includes(o)) cut.push(o);
    }
    const openSqIn = cut.reduce(
      (s, o) => s + o.data.attributes.width * o.data.attributes.height,
      0,
    );
    const openIds = cut.map((o) => o.id);
    const room = lineRoom(r);
    push(
      r,
      flatLine(room, 'wall_gross', roundTenth(grossSqIn / SQ_IN_PER_SQ_FT), [r.id, ...wallIds]),
    );
    push(r, flatLine(room, 'openings', roundTenth(openSqIn / SQ_IN_PER_SQ_FT), [r.id, ...openIds]));
    push(
      r,
      flatLine(room, 'wall_net', roundTenth(Math.max(0, grossSqIn - openSqIn) / SQ_IN_PER_SQ_FT), [
        r.id,
        ...wallIds,
        ...openIds,
      ]),
    );
    addTo(netWall, r, Math.max(0, grossSqIn - openSqIn), [r.id, ...wallIds, ...openIds]);
    addTo(allScopeDry, r, Math.max(0, grossSqIn - openSqIn) + ceilingSqIn(r), [
      r.id,
      ...wallIds,
      ...openIds,
    ]);
  }

  // Floor tile: the room floor less the footprint of base-row cabinet boxes and tubs, x (1 + tile waste + pattern).
  for (const t of layouts) {
    const h = t.data.geometry.host;
    if (h.kind !== 'floor') continue;
    const room = rooms.find((r) => same(r.id, h.roomId));
    if (room === undefined) continue;
    const ids = [t.id, room.id];
    let sqIn = outlineAreaSqIn(ring(room));
    for (const f of footprints) {
      if (!pointInRing(f.at, ring(room))) continue;
      sqIn -= f.areaSqIn;
      ids.push(f.id);
    }
    const sf = Math.max(0, sqIn) / SQ_IN_PER_SQ_FT;
    push(
      room,
      line(
        lineRoom(room),
        'floor_tile',
        sf,
        tileWaste(t.data.attributes.pattern),
        boxesFor(room.data.attributes.floorFinishItemId),
        ids,
      ),
    );
  }

  // Wall tile: each face marked for tile, from the floor to its set height, less openings, x (1 + waste + pattern).
  for (const t of layouts) {
    const h = t.data.geometry.host;
    if (h.kind !== 'wall') continue;
    const wall = walls.find((w) => same(w.id, h.wallId));
    if (wall === undefined) continue;
    const height = Math.min(h.height, wall.data.attributes.height);
    const byRoom = new Map<Room | null, Acc>();
    for (const r of rooms) {
      for (const e of edges(r)) {
        if (e.face === null || e.face.wall !== wall || e.face.side !== h.side) continue;
        const cut = e.openings.filter((o) => openingAreaBelow(o, height) > 0);
        const sqIn = e.length * height - cut.reduce((s, o) => s + openingAreaBelow(o, height), 0);
        addTo(byRoom, r, sqIn, [t.id, wall.id, ...cut.map((o) => o.id)]);
      }
    }
    if (byRoom.size === 0) {
      // A face in no room: the wall's whole line, less its openings.
      const cut = openings.filter(
        (o) =>
          o.data.geometry.hostWallId !== null &&
          same(o.data.geometry.hostWallId, wall.id) &&
          openingAreaBelow(o, height) > 0,
      );
      const sqIn =
        wallLength(wall.data.geometry) * height -
        cut.reduce((s, o) => s + openingAreaBelow(o, height), 0);
      addTo(byRoom, null, sqIn, [t.id, wall.id, ...cut.map((o) => o.id)]);
    }
    const faceBoxes = boxesFor(wall.data.attributes.finishItemId?.[h.side]);
    for (const [r, acc] of byRoom) {
      const sf = Math.max(0, acc.amount) / SQ_IN_PER_SQ_FT;
      push(
        r,
        line(
          lineRoom(r),
          'wall_tile',
          sf,
          tileWaste(t.data.attributes.pattern),
          faceBoxes,
          acc.ids,
        ),
      );
    }
  }

  // Tile showers: their walls, niche faces, bench and curb (a straight lay).
  for (const s of showers) {
    const r = roomAt(showerCentre(s));
    const sf = tileShowerFacesSqIn(s) / SQ_IN_PER_SQ_FT;
    push(r, line(lineRoom(r), 'wall_tile', sf, tileWaste('straight'), boxes, [s.id]));
  }

  // Drywall, x (1 + drywall waste) / sheet area, rounded up to a whole sheet. EZD-3107: in the all scope, per room the
  // net drywall and paint area (EZD-3099) plus the ceiling area (EZD-3103). In the new-work scope: each drywall face of
  // a counted wall, its full length x height, in the wall's room; plus the outline of each counted room.
  const dry = new Map<Room | null, Acc>(opts.scope === 'new' ? [] : allScopeDry);
  for (const w of opts.scope === 'new' ? walls : []) {
    if (!counted(w)) continue;
    const layers = w.data.attributes.layers;
    const faces = [layers[0], layers[layers.length - 1]].filter(
      (l) => l?.material === 'drywall',
    ).length;
    if (faces > 0)
      addTo(dry, wallRoom(w), faces * wallLength(w.data.geometry) * w.data.attributes.height, [
        w.id,
      ]);
  }
  if (opts.scope === 'new')
    for (const r of rooms) if (counted(r)) addTo(dry, r, outlineAreaSqIn(ring(r)), [r.id]);
  const drywallWaste: Waste = { material: 'drywall', pct: settings.waste.drywall };
  const sheets: Count = { unit: 'sheets', per: settings.drywallSheetSqFt };
  for (const [r, acc] of dry) {
    push(
      r,
      line(lineRoom(r), 'drywall', acc.amount / SQ_IN_PER_SQ_FT, drywallWaste, sheets, acc.ids),
    );
  }

  // Casing: counted doors and windows, 2 x height + width per trimmed side, in the opening's room. A door has two sides
  // when rooms lie on both its faces, else one; a window one. Other opening kinds get none.
  const casing = new Map<Room, Acc>();
  for (const o of openings) {
    const { kind, height, width } = o.data.attributes;
    if (!counted(o)) continue;
    const on = openingRooms(o);
    if (on.length === 0) continue;
    const sides = kind === 'door' && on.length > 1 ? 2 : 1;
    addTo(casing, on[0]!, sides * (2 * height + width), [o.id]);
  }

  // Paint: gallons = SF x coats x (1 + paint waste) / coverage.
  const paintWaste: Waste = { material: 'paint', pct: settings.waste.paint };
  const gallons: Count = {
    unit: 'gallons',
    per: settings.paintSqFtPerGallon / settings.paintCoats,
  };
  const trimWaste: Waste = { material: 'trim', pct: settings.waste.trim };
  // EZD-3100: the cabinets the base trim reads; a Demo cabinet takes nothing off.
  const standingCabinets = objects.filter((o) => !('status' in o.data) || o.data.status !== 'demo');
  for (const r of rooms) {
    const room = lineRoom(r);
    if (workIn.has(r)) {
      // Walls: each face around the room, to the room's ceiling height at that wall (or the wall's, when lower), less
      // every opening on it, whatever its size (EZD-3099: the 20 SF rule is removed).
      const paint = new Map<null, Acc>();
      addTo(paint, null, 0, [r.id]);
      for (const e of edges(r)) {
        if (e.face === null) continue;
        const wall = e.face.wall;
        const ceiling = r.data.attributes.ceiling?.wallHeights.find((x) =>
          same(x.wall, wall.id),
        )?.height;
        addTo(paint, null, e.length * Math.min(ceiling ?? Infinity, wall.data.attributes.height), [
          wall.id,
        ]);
        for (const o of e.openings) {
          addTo(paint, null, -o.data.attributes.width * o.data.attributes.height, [o.id]);
        }
      }
      const p = paint.get(null)!;
      // EZD-3110 (2.5D build spec "Takeoff > Building materials": "Paint: net wall area x coats (default 2) / coverage
      // (default 350 SF per gallon)"): in the all scope the walls are the room's net wall area (EZD-3099, to the nearest
      // 0.1 SF as that line is); the new-work scope keeps the faces above. In both, the paint waste is added only when
      // the owner has entered one (none otherwise), so the walls line always has its gallons.
      const net = opts.scope === 'new' ? undefined : netWall.get(r);
      const wallsWaste = settings.waste.paint === null ? null : paintWaste;
      push(
        r,
        net === undefined
          ? line(
              room,
              'paint_walls',
              Math.max(0, p.amount) / SQ_IN_PER_SQ_FT,
              wallsWaste,
              gallons,
              p.ids,
            )
          : line(
              room,
              'paint_walls',
              net.amount / SQ_IN_PER_SQ_FT,
              wallsWaste,
              gallons,
              net.ids,
              roundTenth,
            ),
      );
      // Ceiling: the room's ceiling, the same area as its ceiling line (EZD-3103: sloped for a vault), to the nearest
      // 0.1 SF as that line is, so the two read alike.
      push(
        r,
        line(
          room,
          'paint_ceiling',
          ceilingSqIn(r) / SQ_IN_PER_SQ_FT,
          paintWaste,
          gallons,
          [r.id],
          roundTenth,
        ),
      );
      // EZD-3100: base trim, the inside lengths of the room's non-demo wall faces, less the width of every non-demo door
      // and cased opening on them (a window takes nothing off), less the length of each face covered by the floor zone
      // of non-demo cabinets hosted on it (base, tall and appliance-space boxes, EZD-3019 zoneSpans; island and
      // peninsula boxes stand on their run and wall cabinets are in the upper zone, so neither takes anything off),
      // x (1 + trim waste). To the nearest 0.1 LF.
      const base = new Map<null, Acc>();
      addTo(base, null, 0, [r.id]);
      for (const piece of roomFacePieces(r, walls, wallOpenings)) {
        addTo(base, null, piece.length, [piece.wall.id]);
        for (const o of piece.openings) {
          if (o.data.attributes.kind === 'door' || o.data.attributes.kind === 'cased_opening')
            addTo(base, null, -o.data.attributes.width, [o.id]);
        }
        const [from, to] = piece.span;
        const cover = (s0: number, e0: number) => Math.min(to, e0) - Math.max(from, s0);
        for (const [s0, e0] of zoneSpans(standingCabinets, piece.wall.id, piece.side, 'floor')) {
          if (cover(s0, e0) > 0) addTo(base, null, -cover(s0, e0), []);
        }
        for (const c of cabinetsOnWall(standingCabinets, piece.wall.id, piece.side)) {
          const w = c.cabinet.data.attributes.width;
          if (c.group !== 'wall' && cover(c.offset, c.offset + w) > 0)
            addTo(base, null, 0, [c.cabinet.id]);
        }
      }
      const b = base.get(null)!;
      push(
        r,
        line(
          room,
          'base_trim',
          Math.max(0, b.amount) / IN_PER_FT,
          trimWaste,
          null,
          b.ids,
          roundTenth,
        ),
      );
    }
    const c = casing.get(r);
    if (c !== undefined) push(r, line(room, 'casing', c.amount / IN_PER_FT, null, null, c.ids));
  }

  // Rooms in model order, then "Not in a room"; in each, lines in the formulas table's order.
  const out: TakeoffLine[] = [];
  for (const key of [...rooms, null]) {
    const list = perRoom.get(key) ?? [];
    out.push(
      ...list
        .map((l, i) => ({ l, i }))
        .sort(
          (x, y) => TAKEOFF_ITEMS.indexOf(x.l.item) - TAKEOFF_ITEMS.indexOf(y.l.item) || x.i - y.i,
        )
        .map((x) => x.l),
    );
  }
  return out;
}

// EZD-1614 (vault/build/assumptions/EZD-1614.md Settled "What is left after EZD-733": "the layout's SF and boxes on
// the tile layout bar, from the EZD-1611a functions (no second formula)"; 09i Data shown "floor and wall tile SF with
// waste"): one tile layout's floor or wall tile lines of the takeoff above, summed: the SF with waste and the boxes,
// both null while the tile waste or the pattern adjustment is not entered, and the measured SF before waste. Null
// when the layout has no line (it is not counted in the scope, EZD-3097, or its host is gone).
export function tileLayoutTakeoff(
  objects: readonly ModelObject[],
  settings: TakeoffSettings,
  layoutId: string,
  opts: TakeoffOptions = {},
): { measured: number; sf: number | null; boxes: number | null } | null {
  const lines = roomFinishTakeoff(objects, settings, opts).filter(
    (l) =>
      (l.item === 'floor_tile' || l.item === 'wall_tile') &&
      l.sourceIds[0] !== undefined &&
      same(l.sourceIds[0], layoutId),
  );
  if (lines.length === 0) return null;
  const sum = (xs: (number | null)[]) =>
    xs.some((x) => x === null) ? null : xs.reduce<number>((s, x) => s + (x ?? 0), 0);
  const sf = sum(lines.map((l) => l.total));
  return {
    measured: roundUpTenth(lines.reduce((s, l) => s + l.qty, 0)),
    sf: sf === null ? null : roundUpTenth(sf),
    boxes: sum(lines.map((l) => l.count?.value ?? null)),
  };
}
