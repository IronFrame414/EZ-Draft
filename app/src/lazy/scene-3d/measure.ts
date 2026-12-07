// EZD-1012 (S07 Controls "Measure | Canvas toolbar | Distance between two points"; 04 Tool rail "Measure | Shift+L |
// Distance between two points; no model change | Every editor tab"; AC-EZD-1012-1 "A measured wall length matches the
// plan"; vault/build/assumptions/EZD-1012.md Settled "The rail Measure (Shift+L) works on 3D with snaps to mesh
// vertices and edges"): the 3D Measure tool's steps and snaps. Pure: no three, no DOM, no model writes.
// The steps are the Plan tool's (editor/tools/measure-tool.ts): a press sets the first point, moves stretch the line,
// the next press fixes it, and a press after that starts a new measure; Esc drops the measure, or with none ends the
// tool. The distance is the straight 3D distance in model inches, read in the plan's display rounding
// (formatChipDistance, as the Plan tool reads it), so a wall measured end to end in 3D reads what Plan reads.
// A point snaps to the nearest corner of the mesh under the cursor within SNAP_CAPTURE_PX on screen (the plan's snap
// radius), else to the nearest point on one of its edges within that radius, else it is the surface point hit. Edges
// are the mesh's real edges (edges.ts: open rims and folds), never the diagonals that only split a flat face.
import { formatChipDistance, SNAP_CAPTURE_PX } from '@ezdraft/geometry';

export type Xyz = readonly [number, number, number];

export type Measure3dState = { from: Xyz | null; to: Xyz | null; fixed: boolean };

export type Measure3dInput =
  | { type: 'press'; at: Xyz }
  | { type: 'move'; at: Xyz }
  | { type: 'escape' };

export const initialMeasure3d = (): Measure3dState => ({ from: null, to: null, fixed: false });

export function reduceMeasure3d(
  state: Measure3dState,
  i: Measure3dInput,
): { state: Measure3dState; exit: boolean } {
  if (i.type === 'escape') {
    if (state.from !== null) return { state: initialMeasure3d(), exit: false };
    return { state, exit: true };
  }
  if (i.type === 'move') {
    if (state.from === null || state.fixed) return { state, exit: false };
    return { state: { ...state, to: i.at }, exit: false };
  }
  if (state.from === null || state.fixed) {
    return { state: { from: i.at, to: i.at, fixed: false }, exit: false };
  }
  return { state: { from: state.from, to: i.at, fixed: true }, exit: false };
}

export const distance3d = (a: Xyz, b: Xyz): number => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);

export const measureText3d = (a: Xyz, b: Xyz): string => formatChipDistance(distance3d(a, b));

export type SnapKind = 'vertex' | 'edge' | 'face';
export type Snap3d = { point: Xyz; kind: SnapKind };

// Two candidates this close on screen (px) are a tie, broken by which is nearer the surface point hit (in a top view a
// wall's top corner and its foot fall on one pixel; the one on the face under the cursor is meant).
const TIE_PX = 0.5;

/**
 * Snaps the surface point `hit` under `cursor` (screen px). `edges` are x, y, z per end, two ends per edge, in world
 * inches (edges.ts of the hit mesh, moved to world). `toScreen` projects a world point to screen px (null behind the
 * camera); `ray` is the cursor's pick ray (origin and unit direction), along which an edge's nearest point is found.
 */
export function snapMeasurePoint(o: {
  hit: Xyz;
  edges: ArrayLike<number>;
  cursor: { x: number; y: number };
  ray: { origin: Xyz; dir: Xyz };
  toScreen: (p: Xyz) => { x: number; y: number } | null;
  radius?: number;
}): Snap3d {
  const radius = o.radius ?? SNAP_CAPTURE_PX;
  const onScreen = (p: Xyz): number => {
    const s = o.toScreen(p);
    return s === null ? Infinity : Math.hypot(s.x - o.cursor.x, s.y - o.cursor.y);
  };
  const best = (candidates: Xyz[]): Xyz | null => {
    let found: { p: Xyz; px: number; d: number } | null = null;
    for (const p of candidates) {
      const px = onScreen(p);
      if (px > radius) continue;
      const d = distance3d(p, o.hit);
      if (
        found === null ||
        px < found.px - TIE_PX ||
        (Math.abs(px - found.px) <= TIE_PX && d < found.d)
      )
        found = { p, px, d };
    }
    return found?.p ?? null;
  };
  const e = o.edges;
  const ends: Xyz[] = [];
  const onEdges: Xyz[] = [];
  for (let i = 0; i + 5 < e.length; i += 6) {
    const a: Xyz = [e[i]!, e[i + 1]!, e[i + 2]!];
    const b: Xyz = [e[i + 3]!, e[i + 4]!, e[i + 5]!];
    ends.push(a, b);
    onEdges.push(nearestOnSegmentToRay(a, b, o.ray.origin, o.ray.dir));
  }
  const vertex = best(ends);
  if (vertex !== null) return { point: vertex, kind: 'vertex' };
  const edge = best(onEdges);
  if (edge !== null) return { point: edge, kind: 'edge' };
  return { point: o.hit, kind: 'face' };
}

// The point of segment a-b nearest the line through `origin` along `dir`.
export function nearestOnSegmentToRay(a: Xyz, b: Xyz, origin: Xyz, dir: Xyz): Xyz {
  const u: Xyz = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const w: Xyz = [a[0] - origin[0], a[1] - origin[1], a[2] - origin[2]];
  const dot = (p: Xyz, q: Xyz) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const uu = dot(u, u);
  if (uu === 0) return a;
  const uv = dot(u, dir);
  const vv = dot(dir, dir);
  const uw = dot(u, w);
  const vw = dot(dir, w);
  const den = uu * vv - uv * uv;
  // Parallel: any point will do; the nearer end to the ray's foot.
  let t = den === 0 ? 0 : (uv * vw - vv * uw) / den;
  t = Math.min(1, Math.max(0, t));
  return [a[0] + u[0] * t, a[1] + u[1] * t, a[2] + u[2] * t];
}

/** The scene's Measure tool: whether it is on, the measure and the snapped point under the cursor. */
export type MeasureTool3d = {
  on(): boolean;
  set(on: boolean): void;
  state(): Measure3dState;
  hover(): Snap3d | null;
  press(at: Snap3d): void;
  move(at: Snap3d | null): void;
  /** Esc: drops the measure, or with none turns the tool off. False when the tool was off (the key is not used). */
  escape(): boolean;
  subscribe(listener: () => void): () => void;
};

export function createMeasureTool3d(): MeasureTool3d {
  let on = false;
  let state = initialMeasure3d();
  let hover: Snap3d | null = null;
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const l of [...listeners]) l();
  };
  const step = (i: Measure3dInput) => {
    const next = reduceMeasure3d(state, i);
    if (next.exit) {
      tool.set(false);
      return;
    }
    state = next.state;
  };
  const tool: MeasureTool3d = {
    on: () => on,
    set(next) {
      if (next === on) return;
      on = next;
      state = initialMeasure3d();
      hover = null;
      notify();
    },
    state: () => state,
    hover: () => hover,
    press(at) {
      if (!on) return;
      hover = at;
      step({ type: 'press', at: at.point });
      notify();
    },
    move(at) {
      if (!on) return;
      hover = at;
      if (at !== null) step({ type: 'move', at: at.point });
      notify();
    },
    escape() {
      if (!on) return false;
      step({ type: 'escape' });
      notify();
      return true;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return tool;
}
