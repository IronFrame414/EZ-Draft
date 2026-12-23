// EZD-404 (S04 Layout "plan strip of the run against its wall; Elevation A of the same run with uppers, countertop,
// toe kick, chain dimensions (widths) and height dimensions"; S04 Data shown; AC-EZD-404-2; vault/build/assumptions.md
// EZD-404): where each member of a cabinet run stands in the plan strip and the elevation. Positions run along the
// run's axis from its start (x, inches); heights are from the floor (y up, inches). The chain is the base row's widths
// in order, walked from the same list as `cabinetRunTotal`, so it adds to the run total. Nothing is rounded (03g).
// EZD-733 (AC-EZD-733-1 "Changing the start point moves the cuts on the elevation"; vault/build/assumptions.md
// EZD-733): the tile layout on the face of the host wall the run stands against, drawn in the elevation's x and y.
// EZD-1614 (AC-EZD-1614-1 "wall tile is cut around openings in the elevation"; AC-EZD-1614-2): the wall's openings are
// cut out of that tile, and the 3D scene draws the same pieces (`wallTilePieces3d`).
import type { CabinetFaceLayout, CabinetRow, ModelObject, Point, TileWallSide } from '../schema';
import { tileLayoutRegion, tileSpecOf, wallTileLayout, type TileLayoutObject } from '../tile/hosts';
import { COMPARISON_TOLERANCE_IN } from '../tolerance';
import { tilePieces, type TilePiece, type TilePieces, type TileSpec } from '../tile/layout';
import { cutTileOpenings, wallTileOpenings, type TileOpening } from '../tile/openings';
import { cabinetRunRowPlaces, cabinetRunViews, type CabinetRunViewMember } from './run-view';
import { cabinetRunTotal, objectLookup, type CabinetRun, type CabinetRunMember } from './run';
import {
  CABINET_COUNTERTOP_THICKNESS,
  cabinetHasCounter,
  counterOverhang,
  hostedCabinetHeights,
  toeKickSize,
  type CabinetHeightSpan,
} from './heights';
import type { CabinetRunOverhang } from '../schema';
import { dot, sub } from '../vec';
import { elevationFrameOf, type Frame } from '../elevations/orientation';
import type { WallObject } from '../walls/wall';

// Board S04's height dimensions: 34 1/2" boxes (S04 Height) under a 36" countertop top, an 18" gap, 30" uppers.
// The 6" drawer face is not in the spec (assumptions.md EZD-404). EZD-3017: the countertop thickness and the toe kick
// are the height rules' (heights.ts); the 18" gap is kept only for members with no host of their own, which have no
// wall to hang from (a hosted wall cabinet hangs from its wall's wall-cabinet top).
export { CABINET_COUNTERTOP_THICKNESS, CABINET_DEFAULT_TOE_KICK } from './heights';
export const CABINET_BACKSPLASH_GAP = 18;
export const CABINET_DRAWER_FACE_HEIGHT = 6;

export type CabinetSlotKind = 'box' | 'filler' | 'panel' | 'corner' | 'shelf';
export type CabinetFaceKind = 'door' | 'drawer' | 'false_drawer' | 'panel';

// One face on the elevation, in the same x and y as its slot.
export type CabinetFace = {
  kind: CabinetFaceKind;
  x: number;
  y: number;
  width: number;
  height: number;
};

export type CabinetSlot = {
  id: string;
  row: CabinetRow;
  kind: CabinetSlotKind;
  code: string;
  // A box's type (S04 Data shown); null for fillers, panels, corners and shelves.
  boxType: string | null;
  x: number;
  width: number;
  depth: number;
  // Elevation: the box stands from `bottom` to `top`.
  bottom: number;
  top: number;
  faces: CabinetFace[];
  // EZD-3017: whether the counter runs over it (heights.ts cabinetHasCounter); false in the upper row.
  counter: boolean;
};

export type CabinetChainLink = { id: string; x: number; width: number };
export type CabinetHeightDim = { kind: 'upper' | 'gap' | 'base'; from: number; to: number };
export type CabinetSpan = { x: number; width: number };
export type CabinetWindow = { id: string; x: number; width: number; bottom: number; top: number };

export type CabinetRunLayout = {
  base: CabinetSlot[];
  upper: CabinetSlot[];
  chain: CabinetChainLink[];
  total: number;
  toeKick: (CabinetSpan & { height: number }) | null;
  // EZD-3012b: the toe kick under each stretch of base members that butt together, so a gap between hosted cabinets
  // has none. `toeKick` is their overall extent, first member to last (from the run start, the run total wide, for a
  // row with no host).
  toeKicks: (CabinetSpan & { height: number })[];
  // EZD-3017 rule 7: the toe kick's depth back from the box fronts (3" by default).
  toeKickDepth: number;
  // EZD-3017 rule 6: one piece per stretch of butted members with the counter flag and the same top; a member
  // without the flag (a range) breaks it. `overhang` is the run's, past the boxes on each side; the plan outline
  // (countertops/trace.ts) applies its own.
  countertops: (CabinetSpan & { bottom: number; top: number })[];
  overhang: CabinetRunOverhang;
  heights: CabinetHeightDim[];
  windows: CabinetWindow[];
  // The host wall's extent along the run axis, from the run start; null for a run off every wall.
  wall: { from: number; to: number } | null;
  // EZD-733: the face of the host wall the run stands against, and its tile layout; null for a run off every wall.
  face: CabinetWallFace | null;
  // EZD-3016: the run's x in the elevation of that face as viewed from the room (elevations/orientation.ts):
  // elevation x = elevation.offset + elevation.along * x. Null for a run off every wall.
  elevation: Frame | null;
  tile: CabinetTile | null;
};

// The host wall face in the elevation: x = offset + along * (distance along the wall from its start point).
export type CabinetWallFace = { wallId: string; side: TileWallSide; offset: number; along: 1 | -1 };

// A tile layout in the elevation's x and y: its pieces (cut ones marked) and its start point.
export type CabinetTile = {
  id: string;
  spec: TileSpec;
  pieces: TilePiece[];
  tooMany: boolean;
  start: Point;
  height: number;
  // EZD-1614: the wall's openings cut out of the tile, in the elevation's x and y (tile/layout.ts tilePieceEdges).
  openings: TileOpening[];
};

const lower = (s: string) => s.toLowerCase();

function slotKind(m: CabinetRunMember): CabinetSlotKind {
  switch (m.type) {
    case 'cabinet_box':
      return 'box';
    case 'cabinet_filler':
      return 'filler';
    case 'cabinet_panel':
      return 'panel';
    case 'cabinet_corner':
      return 'corner';
    case 'cabinet_shelf':
      return 'shelf';
  }
}

// The door and drawer faces a layout draws inside the face area (S04 Face > Layout; "elevation redraws").
export function cabinetFaces(
  layout: CabinetFaceLayout,
  x: number,
  bottom: number,
  width: number,
  height: number,
): CabinetFace[] {
  const face = (
    kind: CabinetFaceKind,
    fx: number,
    y: number,
    w: number,
    h: number,
  ): CabinetFace => ({
    kind,
    x: fx,
    y,
    width: w,
    height: h,
  });
  const doors = (count: 1 | 2, h: number): CabinetFace[] =>
    count === 1
      ? [face('door', x, bottom, width, h)]
      : [face('door', x, bottom, width / 2, h), face('door', x + width / 2, bottom, width / 2, h)];
  const drawer = Math.min(CABINET_DRAWER_FACE_HEIGHT, height / 2);
  const topDrawer = (kind: CabinetFaceKind) =>
    face(kind, x, bottom + height - drawer, width, drawer);
  const stack = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      face('drawer', x, bottom + (height * i) / n, width, height / n),
    );
  switch (layout) {
    case 'door_1':
      return doors(1, height);
    case 'doors_2':
      return doors(2, height);
    case 'drawer_door_1':
      return [topDrawer('drawer'), ...doors(1, height - drawer)];
    case 'drawer_doors_2':
      return [topDrawer('drawer'), ...doors(2, height - drawer)];
    case 'false_drawer_door_1':
      return [topDrawer('false_drawer'), ...doors(1, height - drawer)];
    case 'false_drawer_doors_2':
      return [topDrawer('false_drawer'), ...doors(2, height - drawer)];
    case 'drawers_2':
      return stack(2);
    case 'drawers_3':
      return stack(3);
    case 'drawers_4':
      return stack(4);
    case 'open':
      return [];
    case 'panel':
      return [face('panel', x, bottom, width, height)];
  }
}

// EZD-3012a: each member stands at its own x (cabinetRunRowPlaces): a hosted member at its offset, gaps kept; a member
// with no host just after the one before it, as before. EZD-3017: `spanOf` gives its box's floor-to-top span; a base
// row's faces stand on the toe kick (`faceBottom`), so `bottom` there is the face's, the box's own being 0.
function slotsOf(
  members: CabinetRunViewMember[],
  row: CabinetRow,
  spanOf: (m: CabinetRunMember) => CabinetHeightSpan,
  faceBottom: number,
): CabinetSlot[] {
  return members.map(({ member: m, x }) => {
    const a = m.data.attributes;
    const span = spanOf(m);
    const bottom = row === 'base' ? faceBottom : span.bottom;
    const top = span.top;
    const faceH = Math.max(top - bottom, 0);
    const faces =
      m.type === 'cabinet_box'
        ? cabinetFaces(m.data.attributes.faceLayout, x, bottom, a.width, faceH)
        : m.type === 'cabinet_filler' || m.type === 'cabinet_panel' || m.type === 'cabinet_corner'
          ? [{ kind: 'panel' as const, x, y: bottom, width: a.width, height: faceH }]
          : [];
    const slot: CabinetSlot = {
      id: m.id,
      row,
      kind: slotKind(m),
      code: a.code,
      boxType: m.type === 'cabinet_box' ? m.data.attributes.boxType : null,
      x,
      width: a.width,
      depth: a.depth,
      bottom,
      top,
      faces,
      counter: cabinetHasCounter(m, row),
    };
    return slot;
  });
}

// The run's plan strip and elevation. `objects` is the model (or the open floor): members, trim, the host wall and
// its windows are read from it.
export function cabinetRunLayout(
  run: CabinetRun,
  objects: readonly ModelObject[],
): CabinetRunLayout {
  const lookup = objectLookup(objects);
  const runId = lower(run.id);
  const toeKickTrim = objects.find(
    (o) =>
      o.type === 'cabinet_trim' &&
      o.data.attributes.kind === 'toe_kick' &&
      o.data.geometry.row === 'base' &&
      lower(o.data.geometry.runId) === runId,
  );
  const kick = toeKickSize(
    toeKickTrim !== undefined && toeKickTrim.type === 'cabinet_trim'
      ? toeKickTrim.data.attributes.height
      : null,
  );
  const toeKick = kick.height;

  // EZD-3017: a hosted member stands by the height rules (heights.ts); one with no host keeps its own stored height
  // and, in the upper row, hangs the 18" gap over the counter as before.
  const views = cabinetRunViews(objects, run.data.level);
  const baseSpan = (m: CabinetRunMember): CabinetHeightSpan =>
    hostedCabinetHeights(m, 'base', objects) ?? { bottom: 0, top: m.data.attributes.height };
  const base = slotsOf(cabinetRunRowPlaces(run, 'base', objects, views), 'base', baseSpan, toeKick);
  const counterBase = base.filter((s) => s.counter);
  const baseTop = counterBase.reduce((h, s) => Math.max(h, s.top), 0);
  const counterTop = counterBase.length > 0 ? baseTop + CABINET_COUNTERTOP_THICKNESS : 0;
  const gapBottom = counterBase.length > 0 ? counterTop : 0;
  const upperSpan = (m: CabinetRunMember): CabinetHeightSpan => {
    const hosted = hostedCabinetHeights(m, 'upper', objects);
    if (hosted !== null) return hosted;
    const bottom = gapBottom + CABINET_BACKSPLASH_GAP;
    return { bottom, top: bottom + m.data.attributes.height };
  };
  const upper = slotsOf(cabinetRunRowPlaces(run, 'upper', objects, views), 'upper', upperSpan, 0);

  // Rule 6: the countertop covers each stretch of butted members with the counter flag, at their box top plus the
  // counter's thickness; a change of box top (a cabinet with its own height) starts a new piece.
  const countertops: CabinetRunLayout['countertops'] = [];
  for (const s of base) {
    if (!s.counter) continue;
    const last = countertops[countertops.length - 1];
    if (
      last !== undefined &&
      Math.abs(last.x + last.width - s.x) < 1e-9 &&
      Math.abs(last.bottom - s.top) < 1e-9
    )
      last.width += s.width;
    else
      countertops.push({
        x: s.x,
        width: s.width,
        bottom: s.top,
        top: s.top + CABINET_COUNTERTOP_THICKNESS,
      });
  }

  const total = cabinetRunTotal(run, lookup);
  const toeKicks: CabinetRunLayout['toeKicks'] = [];
  for (const s of base) {
    const last = toeKicks[toeKicks.length - 1];
    if (last !== undefined && Math.abs(last.x + last.width - s.x) < 1e-9) last.width += s.width;
    else toeKicks.push({ x: s.x, width: s.width, height: toeKick });
  }
  const kickFrom = Math.min(...toeKicks.map((k) => k.x));
  const kickTo = Math.max(...toeKicks.map((k) => k.x + k.width));
  const heights: CabinetHeightDim[] = [];
  if (counterBase.length > 0) heights.push({ kind: 'base', from: 0, to: counterTop });
  if (upper.length > 0) {
    const upperBottom = upper.reduce((h, s) => Math.min(h, s.bottom), Infinity);
    const upperTop = upper.reduce((h, s) => Math.max(h, s.top), upperBottom);
    heights.push({ kind: 'gap', from: gapBottom, to: upperBottom });
    heights.push({ kind: 'upper', from: upperBottom, to: upperTop });
  }

  const { start, axis, hostWallId } = run.data.geometry;
  let wall: CabinetRunLayout['wall'] = null;
  let face: CabinetWallFace | null = null;
  let elevation: Frame | null = null;
  let tile: CabinetTile | null = null;
  const windows: CabinetWindow[] = [];
  const host = hostWallId === null ? null : lookup(hostWallId);
  if (host !== null && host.type === 'wall') {
    const a = dot(sub(host.data.geometry.start, start), axis);
    const b = dot(sub(host.data.geometry.end, start), axis);
    wall = { from: Math.min(a, b), to: Math.max(a, b) };
    face = wallFace(
      host.id,
      host.data.geometry.start,
      host.data.geometry.end,
      host.data.attributes.thicknessSide,
      start,
      axis,
    );
    const walls = objects.filter(
      (o): o is WallObject => o.type === 'wall' && lower(o.data.level) === lower(host.data.level),
    );
    const view = elevationFrameOf(host, face.side, walls);
    // Run x to the distance along the wall (s = (x - face.offset) * face.along), then into the viewer's frame.
    elevation = {
      offset: view.offset - view.along * face.along * face.offset,
      along: (view.along * face.along) as 1 | -1,
    };
    const layout = wallTileLayout(objects, host.id, face.side);
    if (layout !== null) tile = elevationTile(layout, objects, face);
    const hostKey = lower(host.id);
    for (const o of objects) {
      if (o.type !== 'opening' || o.data.attributes.kind !== 'window') continue;
      if (o.data.geometry.hostWallId === null || lower(o.data.geometry.hostWallId) !== hostKey)
        continue;
      const at = dot(sub(o.data.geometry.center, start), axis);
      const w = o.data.attributes.width;
      const bottom = o.data.attributes.sillHeight;
      windows.push({
        id: o.id,
        x: at - w / 2,
        width: w,
        bottom,
        top: bottom + o.data.attributes.height,
      });
    }
  }

  return {
    base,
    upper,
    chain: base.map((s) => ({ id: s.id, x: s.x, width: s.width })),
    total,
    toeKick: base.length > 0 ? { x: kickFrom, width: kickTo - kickFrom, height: toeKick } : null,
    toeKicks,
    toeKickDepth: kick.depth,
    countertops,
    overhang: counterOverhang(run),
    heights,
    windows,
    wall,
    face,
    elevation,
    tile,
  };
}

// The face of the wall the run stands against (walking the wall start to end, left is the left normal), and how a
// distance along the wall maps to the run's x. A run started off the wall's line stands on the face on that side; one
// started on the line (the drawn finished face, Q-0559) stands on the side away from the wall's thickness.
function wallFace(
  wallId: string,
  wallStart: Point,
  wallEnd: Point,
  thicknessSide: 'left' | 'right' | 'center',
  runStart: Point,
  axis: Point,
): CabinetWallFace {
  const len = Math.hypot(wallEnd.x - wallStart.x, wallEnd.y - wallStart.y);
  const d =
    len > 0 ? { x: (wallEnd.x - wallStart.x) / len, y: (wallEnd.y - wallStart.y) / len } : axis;
  const left = { x: -d.y, y: d.x };
  const across = dot(sub(runStart, wallStart), left);
  const side: TileWallSide =
    across > COMPARISON_TOLERANCE_IN
      ? 'left'
      : across < -COMPARISON_TOLERANCE_IN
        ? 'right'
        : thicknessSide === 'left'
          ? 'right'
          : 'left';
  return {
    wallId,
    side,
    offset: dot(sub(wallStart, runStart), axis),
    along: dot(d, axis) >= 0 ? 1 : -1,
  };
}

const toElevation = (face: CabinetWallFace, p: Point): Point => ({
  x: face.offset + face.along * p.x,
  y: p.y,
});

function elevationTile(
  t: TileLayoutObject,
  objects: readonly ModelObject[],
  face: CabinetWallFace,
): CabinetTile | null {
  const region = tileLayoutRegion(t, objects);
  if (region === null || t.data.geometry.host.kind !== 'wall') return null;
  // Laid out in the elevation's own x and y, so the start point is the lower-left corner of a whole tile as the
  // elevation shows it, whichever way the wall was drawn (a mirrored layout would start one joint off).
  const start = toElevation(face, t.data.geometry.start);
  const openings = wallTileOpenings(t, objects).map((o) => {
    const a = toElevation(face, { x: o.x0, y: o.y0 });
    const b = toElevation(face, { x: o.x1, y: o.y1 });
    return { x0: Math.min(a.x, b.x), y0: o.y0, x1: Math.max(a.x, b.x), y1: o.y1 };
  });
  const r = cutTileOpenings(
    tilePieces(
      region.map((q) => toElevation(face, q)),
      tileSpecOf(t),
      start,
    ),
    openings,
  );
  return {
    id: t.id,
    spec: { ...t.data.attributes },
    pieces: r.pieces,
    tooMany: r.tooMany,
    start,
    height: t.data.geometry.host.height,
    openings,
  };
}

// EZD-1614 (AC-EZD-1614-2 "The same holds in 3D"): a wall tile layout's pieces in the wall frame, laid out as its
// elevation lays them: from the face of the first cabinet run (model order) standing against that face of the wall,
// mapped back to the wall frame, so the 3D face shows the elevation's pieces and cuts; laid in the wall frame itself
// when no run stands there. Openings are cut out. Null for a floor layout or a wall that is gone.
export function wallTilePieces3d(
  t: TileLayoutObject,
  objects: readonly ModelObject[],
): (TilePieces & { openings: TileOpening[] }) | null {
  const host = t.data.geometry.host;
  if (host.kind !== 'wall') return null;
  const wall = objects.find((o) => o.type === 'wall' && lower(o.id) === lower(host.wallId));
  if (wall === undefined || wall.type !== 'wall') return null;
  const key = lower(wall.id);
  let face: CabinetWallFace = { wallId: wall.id, side: host.side, offset: 0, along: 1 };
  for (const o of objects) {
    if (o.type !== 'cabinet_run') continue;
    const g = o.data.geometry;
    if (g.hostWallId === null || lower(g.hostWallId) !== key) continue;
    const f = wallFace(
      wall.id,
      wall.data.geometry.start,
      wall.data.geometry.end,
      wall.data.attributes.thicknessSide,
      g.start,
      g.axis,
    );
    if (f.side === host.side) {
      face = f;
      break;
    }
  }
  const tile = elevationTile(t, objects, face);
  if (tile === null) return null;
  const back = (p: Point) => wallStartFromElevation(face, p);
  return {
    tooMany: tile.tooMany,
    openings: wallTileOpenings(t, objects),
    pieces: tile.pieces.map((p) => ({
      ...p,
      points: p.points.map(back),
      ...(p.holes === undefined ? {} : { holes: p.holes.map((h) => h.map(back)) }),
    })),
  };
}

// The wall-frame start point for a start point typed or dragged in the elevation's x and y.
export const wallStartFromElevation = (face: CabinetWallFace, p: Point): Point => ({
  x: (p.x - face.offset) * face.along,
  y: p.y,
});

// R24: an interior elevation for every wall that hosts a cabinet run. Letters go A, B, C ... in the order the walls'
// first runs appear in the model; a run off every wall has an elevation of its own (assumptions.md EZD-404).
export function cabinetElevationLetter(run: CabinetRun, objects: readonly ModelObject[]): string {
  const keyOf = (r: CabinetRun) => lower(r.data.geometry.hostWallId ?? r.id);
  const keys: string[] = [];
  for (const o of objects) {
    if (o.type !== 'cabinet_run') continue;
    const k = keyOf(o);
    if (!keys.includes(k)) keys.push(k);
  }
  let i = keys.indexOf(keyOf(run));
  if (i < 0) i = keys.length;
  let letter = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26))
    letter = String.fromCharCode(65 + ((n - 1) % 26)) + letter;
  return letter;
}
