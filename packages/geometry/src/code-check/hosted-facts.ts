// EZD-3115 (2.5D build spec "Code checks > What the model exposes to rules": "Wall-hosted device offsets and heights,
// and the counter runs and wall segments they sit on" and "Counter run lengths, breaks (sinks, ranges, ends) and
// island or peninsula dimensions"; audit decision "Code checks (reversal 7)": checks stay a run the user starts, so
// this is read during that run only; vault/build/assumptions/EZD-3115.md): the facts the countertop and receptacle
// rules read off the new model shapes, worked out once per model document and kept for it (a WeakMap on the
// document, as the rules' other memos), never per rule. Pure.
//
//   - Devices: each device's plan point and centre height (electrical/device-place.ts), its host kind, and for a
//     wall-hosted one its wall, face, offset and height, the wall segment it sits on (the face between the wall's
//     ends and its door openings) and the counter run on that face its offset falls in. A floor or ceiling device
//     has no wall, offset or run. A run-side device names its island or peninsula run.
//   - Counter runs: on each wall face that hosts cabinets (cabinets/run-view.ts, EZD-3012), and on each island or
//     peninsula run, the stretches of base-row boxes that carry countertop, end to end. A box that carries no top
//     (counter false: a range space), a tall box or a gap ends a run; a sink base is listed as a sink break inside it.
//     Each run has its start and end (inches along the face from the wall's start, or along the run's axis), its
//     top height (its tallest box plus the 1 1/2" top, cabinets/elevation.ts) and its breaks.
//   - Islands and peninsulas: each run's length and depth over its base boxes, and with the run's overhang.
//   - Countertop pieces: each piece's kind, top height, wall lines and depth, as the rules read them; a piece over an
//     island or peninsula run takes that run's kind.
import { CABINET_COUNTERTOP_THICKNESS } from '../cabinets/elevation';
import { cabinetRunKind, cabinetRunOverhang } from '../cabinets/hosting';
import { hostedCabinetHeights } from '../cabinets/heights';
import { cabinetRunViews, type CabinetRunView, type CabinetRunViewMember } from '../cabinets/run-view';
import type { CabinetRunMember } from '../cabinets/run';
import { deviceMountHeight, devicePlanPoint } from '../electrical/device-place';
import { pointInRing } from '../rooms/area';
import type { ModelDocument, ModelObject, Point } from '../schema';
import { COMPARISON_TOLERANCE_IN } from '../tolerance';
import { add } from '../vec';
import { wallLength } from '../walls/wall';
import {
  counterLines,
  minRect,
  pieceKind,
  pieceTop,
  type Line,
  type Piece,
  type PieceKind,
} from './rules/nec-100-230-3/geometry';

const tol = COMPARISON_TOLERANCE_IN;
const lower = (s: string) => s.toLowerCase();

type Device = Extract<ModelObject, { type: 'device' }>;
type Wall = Extract<ModelObject, { type: 'wall' }>;
type Run = Extract<ModelObject, { type: 'cabinet_run' }>;

export type CounterBreakKind = 'sink' | 'range' | 'end';
/** A break of a counter run: from and to along its host (equal at a bare end), the member that makes it if any. */
export type CounterBreak = { kind: CounterBreakKind; from: number; to: number; memberId: string | null; outline: Point[] };

export type CounterRunHost =
  | { kind: 'wall'; wallId: string; side: 'left' | 'right' }
  | { kind: 'run'; runId: string; runKind: 'island' | 'peninsula' };

export type CounterRun = {
  host: CounterRunHost;
  level: string;
  // Inches along the host from the wall's start (on the face) or the run's start (on its axis).
  start: number;
  end: number;
  length: number;
  // Inches above the floor to the top of the counter.
  top: number;
  // The break at each end and each sink inside the run, in order along the host.
  breaks: CounterBreak[];
  memberIds: string[];
  // The plan outline of the run's boxes (back at the face, front at the deepest box).
  outline: Point[];
  // EZD-3118: how far the top overhangs the boxes' front, in inches: the largest front overhang of the cabinet runs
  // that list the run's boxes (cabinets/hosting.ts cabinetRunOverhang), 0 when none gives one.
  overhang: number;
};

export type IslandRun = {
  runId: string;
  kind: 'island' | 'peninsula';
  level: string;
  // Over the base boxes, along the run's axis and front to back.
  length: number;
  depth: number;
  // The top: the boxes plus the run's overhang on each side.
  topLength: number;
  topDepth: number;
  top: number;
};

export type WallSegment = { wallId: string; side: 'left' | 'right'; from: number; to: number };

export type DeviceFacts = {
  id: string;
  host: 'wall' | 'run_side' | 'floor' | 'ceiling' | 'none';
  point: Point | null;
  height: number | null;
  // Wall-hosted only.
  wall: { wallId: string; side: 'left' | 'right'; offset: number } | null;
  segment: WallSegment | null;
  counterRun: CounterRun | null;
  // Run-side only.
  island: IslandRun | null;
};

export type PieceFacts = { kind: PieceKind; top: number; lines: Line[]; depth: number };

export type HostedFacts = {
  counterRuns: readonly CounterRun[];
  islands: readonly IslandRun[];
  device: (d: Device) => DeviceFacts;
  piece: (p: Piece) => PieceFacts;
  /** The counter runs on one wall face, in order along it. */
  runsOn: (wallId: string, side: 'left' | 'right') => CounterRun[];
};

// ---------------------------------------------------------------------------------------------------------------

// EZD-3017: a hosted box's top by the cabinet height rules (cabinets/heights.ts), so the code check and the drawings
// read the same height; a member with no host keeps its override, else its own stored height.
const boxTop = (m: CabinetRunMember, objects: readonly ModelObject[]): number =>
  hostedCabinetHeights(m, 'base', objects)?.top ??
  (m.type === 'cabinet_box' ? (m.data.attributes.heightOverride ?? m.data.attributes.height) : m.data.attributes.height);
const carriesTop = (m: CabinetRunMember): boolean => {
  if (m.type !== 'cabinet_box') return m.type === 'cabinet_filler' || m.type === 'cabinet_corner';
  const a = m.data.attributes;
  if (a.boxType === 'tall' || a.group === 'tall') return false;
  return a.counter ?? true;
};
// A box that carries no top and is not tall stands for an appliance space in the counter: a range (or cooktop).
const isRangeSpace = (m: CabinetRunMember): boolean =>
  m.type === 'cabinet_box' &&
  m.data.attributes.counter === false &&
  m.data.attributes.boxType !== 'tall' &&
  m.data.attributes.group !== 'tall';
const isSinkBase = (m: CabinetRunMember) => m.type === 'cabinet_box' && m.data.attributes.boxType === 'sink_base';

/** The view's front: away from its host wall's body; on a run, the axis's left (schema/cabinet.ts). */
function viewFront(view: CabinetRunView, objects: readonly ModelObject[]): Point {
  const left = { x: -view.axis.y, y: view.axis.x };
  if (view.host.kind !== 'wall') return left;
  const id = lower(view.host.wallId);
  const wall = objects.find((o): o is Wall => o.type === 'wall' && lower(o.id) === id);
  if (wall === undefined) return left;
  // The left face lies on the wall line's left (walls/wall.ts wallFaceLines), so its front is that normal.
  const L = wallLength(wall.data.geometry);
  if (L <= tol) return left;
  const { start, end } = wall.data.geometry;
  const n = { x: -(end.y - start.y) / L, y: (end.x - start.x) / L };
  return view.host.side === 'left' ? n : { x: -n.x, y: -n.y };
}

function outlineOf(view: CabinetRunView, front: Point, x0: number, x1: number, depth: number): Point[] {
  const at = (u: number, v: number) => add(add(view.start, view.axis, u), front, v);
  return [at(x0, 0), at(x1, 0), at(x1, depth), at(x0, depth)];
}

// EZD-3118: the front overhang the cabinet runs listing these boxes give, the largest; 0 when none lists them.
function frontOverhang(ids: readonly string[], objects: readonly ModelObject[]): number {
  const want = new Set(ids.map(lower));
  let o = 0;
  for (const r of objects) {
    if (r.type !== 'cabinet_run' || !r.data.attributes.base.some((id) => want.has(lower(id)))) continue;
    o = Math.max(o, cabinetRunOverhang(r).front);
  }
  return o;
}

function runsOfView(view: CabinetRunView, level: string, objects: readonly ModelObject[], host: CounterRunHost): CounterRun[] {
  const front = viewFront(view, objects);
  const row: CabinetRunViewMember[] = [...view.base].sort((a, b) => a.x - b.x);
  const out: CounterRun[] = [];
  const memberBreak = (m: CabinetRunMember, x: number): CounterBreak => ({
    kind: isRangeSpace(m) ? 'range' : 'end',
    from: x,
    to: x + m.data.attributes.width,
    memberId: m.id,
    outline: outlineOf(view, front, x, x + m.data.attributes.width, m.data.attributes.depth),
  });
  const bareEnd = (x: number): CounterBreak => ({ kind: 'end', from: x, to: x, memberId: null, outline: [] });
  let cur: { start: number; end: number; top: number; depth: number; ids: string[]; breaks: CounterBreak[] } | null = null;
  let before: CounterBreak | null = null;
  const close = (after: CounterBreak) => {
    if (cur === null) return;
    out.push({
      host,
      level,
      start: cur.start,
      end: cur.end,
      length: cur.end - cur.start,
      top: cur.top + CABINET_COUNTERTOP_THICKNESS,
      breaks: [...cur.breaks, after],
      memberIds: cur.ids,
      outline: outlineOf(view, front, cur.start, cur.end, cur.depth),
      overhang: frontOverhang(cur.ids, objects),
    });
    cur = null;
  };
  for (const { member: m, x } of row) {
    const w = m.data.attributes.width;
    if (!carriesTop(m)) {
      const b = memberBreak(m, x);
      close(b);
      before = b;
      continue;
    }
    if (cur !== null && x > cur.end + tol) {
      close(bareEnd(cur.end));
      before = null;
    }
    if (cur === null) {
      cur = { start: x, end: x, top: 0, depth: 0, ids: [], breaks: [before ?? bareEnd(x)] };
    }
    cur.end = Math.max(cur.end, x + w);
    cur.top = Math.max(cur.top, boxTop(m, objects));
    cur.depth = Math.max(cur.depth, m.data.attributes.depth);
    cur.ids.push(m.id);
    if (isSinkBase(m))
      cur.breaks.push({ kind: 'sink', from: x, to: x + w, memberId: m.id, outline: outlineOf(view, front, x, x + w, m.data.attributes.depth) });
    before = null;
  }
  if (cur !== null) close(bareEnd((cur as { end: number }).end));
  return out;
}

function islandOf(run: Run, view: CabinetRunView, objects: readonly ModelObject[]): IslandRun | null {
  const kind = cabinetRunKind(run);
  if (kind === 'wall') return null;
  const base = view.base;
  const u0 = base.length === 0 ? 0 : Math.min(...base.map((b) => b.x));
  const u1 = base.length === 0 ? 0 : Math.max(...base.map((b) => b.x + b.member.data.attributes.width));
  const depth = base.reduce((d, b) => Math.max(d, b.member.data.attributes.depth), 0);
  const top = base.filter((b) => carriesTop(b.member)).reduce((h, b) => Math.max(h, boxTop(b.member, objects)), 0);
  const o = cabinetRunOverhang(run);
  return {
    runId: run.id,
    kind,
    level: run.data.level,
    length: u1 - u0,
    depth,
    topLength: u1 - u0 + o.left + o.right,
    topDepth: depth + o.front + o.back,
    top: top > 0 ? top + CABINET_COUNTERTOP_THICKNESS : 0,
  };
}

// The face of the wall between its ends and its door openings, holding the offset.
function segmentAt(wall: Wall, side: 'left' | 'right', offset: number, objects: readonly ModelObject[]): WallSegment {
  const L = wallLength(wall.data.geometry);
  let from = 0;
  let to = L;
  const id = lower(wall.id);
  for (const o of objects) {
    if (o.type !== 'opening') continue;
    const g = o.data.geometry as { hostWallId: string | null; offset?: number | null };
    if (g.hostWallId === null || lower(g.hostWallId) !== id || g.offset === undefined || g.offset === null) continue;
    const k = o.data.attributes.kind;
    if (k !== 'door' && k !== 'garage_door') continue;
    const a = g.offset - o.data.attributes.width / 2;
    const b = g.offset + o.data.attributes.width / 2;
    if (b <= offset + tol) from = Math.max(from, b);
    else if (a >= offset - tol) to = Math.min(to, a);
  }
  return { wallId: wall.id, side, from, to };
}

const centroid = (pts: readonly Point[]): Point => ({
  x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
  y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
});

// A test hook: how many times the facts were worked out (AC-EZD-3115-3, once per model document).
let builds = 0;
export const hostedFactsBuildCount = (): number => builds;

function build(model: ModelDocument): HostedFacts {
  builds += 1;
  const objects = model.objects;
  const levels = new Set<string>();
  for (const o of objects) if (o.type === 'cabinet_run' || o.type === 'device') levels.add(lower(o.data.level));
  const counterRuns: CounterRun[] = [];
  const islands: IslandRun[] = [];
  const runsById = new Map(objects.filter((o): o is Run => o.type === 'cabinet_run').map((r) => [lower(r.id), r]));
  for (const level of levels) {
    for (const view of cabinetRunViews(objects, level)) {
      if (view.host.kind === 'wall') {
        counterRuns.push(...runsOfView(view, level, objects, { kind: 'wall', wallId: view.host.wallId, side: view.host.side }));
        continue;
      }
      const run = runsById.get(lower(view.host.runId));
      if (run === undefined) continue;
      const island = islandOf(run, view, objects);
      if (island === null) continue;
      islands.push(island);
      counterRuns.push(...runsOfView(view, level, objects, { kind: 'run', runId: run.id, runKind: island.kind }));
    }
  }
  const walls = new Map(objects.filter((o): o is Wall => o.type === 'wall').map((w) => [lower(w.id), w]));
  const islandById = new Map(islands.map((i) => [lower(i.runId), i]));
  const runsOn = (wallId: string, side: 'left' | 'right') =>
    counterRuns.filter((r) => r.host.kind === 'wall' && lower(r.host.wallId) === lower(wallId) && r.host.side === side);

  const devices = new Map<string, DeviceFacts>();
  const device = (d: Device): DeviceFacts => {
    const key = lower(d.id);
    const hit = devices.get(key);
    if (hit !== undefined) return hit;
    const host = d.data.geometry.host;
    const facts: DeviceFacts = {
      id: d.id,
      host: host === undefined ? 'none' : host.kind,
      point: devicePlanPoint(d, objects),
      height: deviceMountHeight(d),
      wall: null,
      segment: null,
      counterRun: null,
      island: null,
    };
    if (host?.kind === 'wall') {
      facts.wall = { wallId: host.wallId, side: host.side, offset: host.offset };
      const wall = walls.get(lower(host.wallId));
      if (wall !== undefined) facts.segment = segmentAt(wall, host.side, host.offset, objects);
      facts.counterRun =
        runsOn(host.wallId, host.side).find((r) => host.offset >= r.start - tol && host.offset <= r.end + tol) ?? null;
    } else if (host?.kind === 'run_side') {
      facts.island = islandById.get(lower(host.runId)) ?? null;
    }
    devices.set(key, facts);
    return facts;
  };

  const pieces = new Map<string, PieceFacts>();
  const piece = (p: Piece): PieceFacts => {
    const key = lower(p.id);
    const hit = pieces.get(key);
    if (hit !== undefined) return hit;
    const outline = p.data.geometry.outline;
    // A piece over an island or peninsula run's boxes takes that run's kind.
    const over = counterRuns.find(
      (r) => r.host.kind === 'run' && lower(r.level) === lower(p.data.level) && r.outline.length > 0 && pointInRing(centroid(r.outline), outline),
    );
    const kind: PieceKind = over !== undefined && over.host.kind === 'run' ? over.host.runKind : pieceKind(p);
    const facts: PieceFacts = { kind, top: pieceTop(model, p), lines: counterLines(p), depth: minRect(outline).short };
    pieces.set(key, facts);
    return facts;
  };

  return { counterRuns, islands, device, piece, runsOn };
}

const memo = new WeakMap<ModelDocument, HostedFacts>();
/** The hosted facts of the model, worked out on first ask and kept for that document. */
export function hostedFacts(model: ModelDocument): HostedFacts {
  let f = memo.get(model);
  if (f === undefined) {
    f = build(model);
    memo.set(model, f);
  }
  return f;
}
