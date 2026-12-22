// EZD-3151 (decision "Spec Q3. Layout import": "a layout solved from the written dimensions, not the drawn lengths";
// decision 1: a written length is an inside length; AC-EZD-3151-1..4): the sketch read of EZD-3150 solved into walls
// as inside-face lines in inches. Hand drawings are not to scale, so the drawing gives each wall only its direction
// and which corners it joins; the lengths come from the written dimensions.
//   - A wall drawn within 8° of 0, 90, 180 or 270 degrees (the spec's snap angle) is made square; any other keeps
//     its drawn angle.
//   - A wall with a written dimension gets exactly that length, whatever its drawn length (written).
//   - A wall with none is solved where its closed loop fixes it (computed). Where the loop cannot fix it, it is its
//     drawn length times the median inches-per-pixel of the written walls (estimated) and listed as a missing
//     dimension.
//   - A loop whose written dimensions cannot close is listed as a conflict naming them. No length is changed to close
//     it: the loop is left open where it does not meet.
// EZD-3154 (spec "Starting a model" item 2; AC-EZD-3154-1, -2): a scan drawn to scale gives the solver the underlay's
// scale. Then a wall with no written dimension that the loops do not fix is its drawn length times that scale and is
// marked measured, not listed as missing; a written wall whose length differs from its scaled drawn length by more
// than the company's measurement tolerance is listed for review (scale_mismatch) with both values, and keeps the
// written length unless the user picked the measured one (useMeasured).
// Openings keep their wall and their share of its length. Pure and deterministic (input order decides every tie):
// no AI, no database, no zod. The input type mirrors app/src/lib/sketch/sketch-read.ts (SketchLayout), which this
// package cannot import. Pixels count from the image's top-left with y down; the solved plan has y up.
import { formatLength } from '../length';
import type { Point } from '../schema/common';

export type SketchSolveCorner = { id: string; x: number; y: number };
export type SketchSolveWall = { id: string; from: string; to: string };
export type SketchSolveOpening = {
  kind: string;
  wall: string;
  at: number;
  widthText: string | null;
  widthIn: number | null;
};
export type SketchSolveDimension = {
  text: string;
  inches: number | null;
  measures: { wall: string } | { from: string; to: string };
};
/** EZD-3154: the scale of a scan drawn to scale. */
export type SketchSolveScale = {
  /** Real inches per drawn pixel (the underlay's calibration). */
  inchesPerPixel: number;
  /** A written length further than this (in) from its scaled drawn length is listed for review. */
  toleranceIn: number;
  /** Walls whose measured length the user picked over the written one. */
  useMeasured?: readonly string[];
};

export type SketchSolveInput = {
  corners: readonly SketchSolveCorner[];
  walls: readonly SketchSolveWall[];
  openings: readonly SketchSolveOpening[];
  dimensions: readonly SketchSolveDimension[];
  /** EZD-3154: given for a scan drawn to scale; a hand sketch has none. */
  scale?: SketchSolveScale;
};

export type SketchLengthSource = 'written' | 'computed' | 'estimated' | 'measured';

/** A solved wall: its inside-face line from its `from` corner, in inches. `dimension` is the written text it took. */
export type SolvedSketchWall = {
  id: string;
  fromCorner: string;
  toCorner: string;
  from: Point;
  to: Point;
  lengthIn: number;
  source: SketchLengthSource;
  dimension: string | null;
};

/** An opening on its wall: `at` is its center's share of the wall from the wall's `from` corner. */
export type SolvedSketchOpening = {
  kind: string;
  wall: string;
  at: number;
  centerIn: number;
  widthText: string | null;
  widthIn: number | null;
};

export type SketchUnresolved =
  | { kind: 'missing_dimension'; wall: string }
  | { kind: 'conflict'; walls: string[]; dimensions: string[] }
  | { kind: 'unplaced_dimension'; dimension: string }
  // EZD-3154: a written length that differs from the scaled drawn length; `use` is the one the wall takes.
  | {
      kind: 'scale_mismatch';
      wall: string;
      text: string;
      writtenIn: number;
      measuredIn: number;
      use: 'written' | 'measured';
    };

export type SolvedSketchLayout = {
  corners: { id: string; at: Point }[];
  walls: SolvedSketchWall[];
  openings: SolvedSketchOpening[];
  unresolved: SketchUnresolved[];
  /** The median inches-per-pixel of the written walls (EZD-3154: the given scale); null when neither is known. */
  inchesPerPixel: number | null;
};

/** The spec's snap angle (2.5D build spec, Snapping: "angles within 8° of 0, 90, 180 and 270 degrees"). */
export const SKETCH_SQUARE_SNAP_DEG = 8;
/** How far a loop may miss closing, in inches, before it is a conflict (vault/build/assumptions/EZD-3151.md). */
export const SKETCH_CLOSE_TOLERANCE_IN = 1 / 16;
/** The scale used for estimates when no wall is written (vault/build/assumptions/EZD-3151.md). */
export const SKETCH_FALLBACK_INCHES_PER_PIXEL = 1;

const EPS = 1e-9;

// The wall's plan direction (y up): exact unit axes within the snap angle, else the drawn angle.
function wallDirection(from: SketchSolveCorner, to: SketchSolveCorner): Point {
  const dx = to.x - from.x;
  const dy = -(to.y - from.y);
  const len = Math.hypot(dx, dy);
  if (len === 0) return { x: 1, y: 0 };
  let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (deg < 0) deg += 360;
  const axes: [number, Point][] = [
    [0, { x: 1, y: 0 }],
    [90, { x: 0, y: 1 }],
    [180, { x: -1, y: 0 }],
    [270, { x: 0, y: -1 }],
    [360, { x: 1, y: 0 }],
  ];
  for (const [a, u] of axes) if (Math.abs(deg - a) <= SKETCH_SQUARE_SNAP_DEG) return u;
  return { x: dx / len, y: dy / len };
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

// Reduced row echelon form of a square system [n | rhs] (n is k×k). Returns, per column, the solved value when the
// column is fixed by the system (a pivot whose row has no free column), else null.
function solveDetermined(n: number[][], rhs: number[]): (number | null)[] {
  const k = rhs.length;
  const m = n.map((row, i) => [...row, rhs[i]!]);
  const pivotRowOf: number[] = new Array<number>(k).fill(-1);
  let r = 0;
  for (let c = 0; c < k && r < k; c++) {
    let best = r;
    for (let i = r + 1; i < k; i++) if (Math.abs(m[i]![c]!) > Math.abs(m[best]![c]!)) best = i;
    if (Math.abs(m[best]![c]!) < EPS) continue;
    [m[r], m[best]] = [m[best]!, m[r]!];
    const p = m[r]![c]!;
    for (let j = 0; j <= k; j++) m[r]![j]! /= p;
    for (let i = 0; i < k; i++) {
      if (i === r) continue;
      const f = m[i]![c]!;
      if (f === 0) continue;
      for (let j = 0; j <= k; j++) m[i]![j]! -= f * m[r]![j]!;
    }
    pivotRowOf[c] = r;
    r++;
  }
  const free = pivotRowOf.map((row, c) => (row === -1 ? c : -1)).filter((c) => c >= 0);
  return pivotRowOf.map((row) => {
    if (row === -1) return null;
    for (const f of free) if (Math.abs(m[row]![f]!) > EPS) return null;
    return m[row]![k]!;
  });
}

type Cycle = Map<number, number>; // wall index -> +1 or -1 as the loop runs through it

/** Solves the sketch read into an accurate layout from its written dimensions (AC-EZD-3151-1..4). */
export function solveSketchLayout(input: SketchSolveInput): SolvedSketchLayout {
  const unresolved: SketchUnresolved[] = [];
  const cornerById = new Map(input.corners.map((c) => [c.id, c]));
  const walls = input.walls.filter(
    (w) => cornerById.has(w.from) && cornerById.has(w.to) && w.from !== w.to,
  );
  const wallIndex = new Map(walls.map((w, i) => [w.id, i]));
  const dirs = walls.map((w) => wallDirection(cornerById.get(w.from)!, cornerById.get(w.to)!));
  const drawnPx = walls.map((w) => {
    const a = cornerById.get(w.from)!;
    const b = cornerById.get(w.to)!;
    return Math.hypot(b.x - a.x, b.y - a.y);
  });

  // Written lengths: a dimension on a wall, or between the two corners a wall joins.
  const written: ({ inches: number; text: string } | null)[] = walls.map(() => null);
  const clashes = new Map<number, string[]>();
  for (const d of input.dimensions) {
    let i: number | undefined;
    if ('wall' in d.measures) i = wallIndex.get(d.measures.wall);
    else {
      const { from, to } = d.measures;
      i = walls.findIndex(
        (w) => (w.from === from && w.to === to) || (w.from === to && w.to === from),
      );
      if (i < 0) i = undefined;
    }
    if (i === undefined) {
      unresolved.push({ kind: 'unplaced_dimension', dimension: d.text });
      continue;
    }
    if (d.inches === null) continue;
    const had = written[i];
    if (had === null || had === undefined) written[i] = { inches: d.inches, text: d.text };
    else if (Math.abs(had.inches - d.inches) > SKETCH_CLOSE_TOLERANCE_IN) {
      const list = clashes.get(i) ?? [had.text];
      list.push(d.text);
      clashes.set(i, list);
    }
  }
  for (const [i, texts] of clashes)
    unresolved.push({ kind: 'conflict', walls: [walls[i]!.id], dimensions: texts });

  const ratios: number[] = [];
  walls.forEach((_, i) => {
    const w = written[i];
    if (w && drawnPx[i]! > 0) ratios.push(w.inches / drawnPx[i]!);
  });
  const toScale = input.scale ?? null;
  const inchesPerPixel = toScale ? toScale.inchesPerPixel : median(ratios);
  const estimateOf = (i: number): number =>
    drawnPx[i]! * (inchesPerPixel ?? SKETCH_FALLBACK_INCHES_PER_PIXEL);

  // EZD-3154: written lengths checked against the scale; a picked measured length replaces the written one.
  const pickedMeasured = walls.map(() => false);
  if (toScale) {
    const picked = new Set(toScale.useMeasured ?? []);
    walls.forEach((w, i) => {
      const wr = written[i];
      if (!wr) return;
      const measuredIn = estimateOf(i);
      if (Math.abs(wr.inches - measuredIn) <= toScale.toleranceIn) return;
      const use = picked.has(w.id) ? 'measured' : 'written';
      if (use === 'measured') pickedMeasured[i] = true;
      unresolved.push({
        kind: 'scale_mismatch',
        wall: w.id,
        text: wr.text,
        writtenIn: wr.inches,
        measuredIn,
        use,
      });
    });
  }

  // Spanning forest by breadth-first walk in input order; each wall off the tree closes one loop.
  const wallsAt = new Map<string, number[]>();
  walls.forEach((w, i) => {
    for (const c of [w.from, w.to]) {
      const list = wallsAt.get(c) ?? [];
      list.push(i);
      wallsAt.set(c, list);
    }
  });
  const parent = new Map<string, { wall: number; sign: number; from: string } | null>();
  const order: string[] = [];
  const roots: string[] = [];
  const offTree: number[] = [];
  const seenWall = new Set<number>();
  walls.forEach((w0) => {
    if (parent.has(w0.from)) return;
    roots.push(w0.from);
    parent.set(w0.from, null);
    const queue = [w0.from];
    while (queue.length > 0) {
      const c = queue.shift()!;
      order.push(c);
      for (const i of wallsAt.get(c) ?? []) {
        if (seenWall.has(i)) continue;
        seenWall.add(i);
        const w = walls[i]!;
        const other = w.from === c ? w.to : w.from;
        if (parent.has(other)) offTree.push(i);
        else {
          parent.set(other, { wall: i, sign: w.from === c ? 1 : -1, from: c });
          queue.push(other);
        }
      }
    }
  });
  const pathTo = (corner: string): Cycle => {
    const coef: Cycle = new Map();
    let c = corner;
    for (let p = parent.get(c); p; p = parent.get(c)) {
      coef.set(p.wall, (coef.get(p.wall) ?? 0) + p.sign);
      c = p.from;
    }
    return coef;
  };
  const cycles: Cycle[] = offTree.map((i) => {
    const w = walls[i]!;
    const coef: Cycle = new Map([[i, 1]]);
    for (const [j, s] of pathTo(w.from)) coef.set(j, (coef.get(j) ?? 0) + s);
    for (const [j, s] of pathTo(w.to)) coef.set(j, (coef.get(j) ?? 0) - s);
    for (const [j, s] of [...coef]) if (s === 0) coef.delete(j);
    return new Map([...coef].sort((a, b) => a[0] - b[0]));
  });

  // Lengths: written first; then what the loops fix; then the fewest estimates, in input order, until the loops
  // fix the rest. A wall the loops could not fix from the written lengths alone is estimated.
  const lengths: (number | null)[] = walls.map((_, i) =>
    pickedMeasured[i] ? estimateOf(i) : (written[i]?.inches ?? null),
  );
  const unwritten: SketchLengthSource = toScale ? 'measured' : 'estimated';
  const source: SketchLengthSource[] = walls.map((_, i) =>
    pickedMeasured[i] ? 'measured' : written[i] ? 'written' : unwritten,
  );
  const inLoop = new Set<number>();
  for (const cy of cycles) for (const j of cy.keys()) inLoop.add(j);
  let firstPass = true;
  for (;;) {
    const unknown = walls.map((_, i) => i).filter((i) => lengths[i] === null && inLoop.has(i));
    if (unknown.length === 0) break;
    const col = new Map(unknown.map((i, c) => [i, c]));
    const rows: number[][] = [];
    const b: number[] = [];
    for (const cy of cycles) {
      for (const axis of ['x', 'y'] as const) {
        const row = new Array<number>(unknown.length).fill(0);
        let rhs = 0;
        for (const [j, s] of cy) {
          const d = dirs[j]![axis];
          const c = col.get(j);
          if (c !== undefined) row[c]! += s * d;
          else rhs -= s * d * lengths[j]!;
        }
        rows.push(row);
        b.push(rhs);
      }
    }
    // Normal equations: the same unknowns are fixed, and a conflicting loop gets its least-squares lengths.
    const k = unknown.length;
    const n = Array.from({ length: k }, (_, p) =>
      Array.from({ length: k }, (_, q) => rows.reduce((t, row) => t + row[p]! * row[q]!, 0)),
    );
    const nb = Array.from({ length: k }, (_, p) =>
      rows.reduce((t, row, r) => t + row[p]! * b[r]!, 0),
    );
    const solved = solveDetermined(n, nb);
    unknown.forEach((i, c) => {
      const v = solved[c];
      if (v === null || v === undefined) return;
      lengths[i] = v > SKETCH_CLOSE_TOLERANCE_IN ? v : estimateOf(i);
      if (firstPass && v > SKETCH_CLOSE_TOLERANCE_IN) source[i] = 'computed';
    });
    firstPass = false;
    const next = unknown.find((i) => lengths[i] === null);
    if (next === undefined) break;
    lengths[next] = estimateOf(next);
  }
  walls.forEach((w, i) => {
    if (lengths[i] === null) lengths[i] = estimateOf(i);
    if (source[i] === 'estimated') unresolved.push({ kind: 'missing_dimension', wall: w.id });
  });

  // Loops that do not close: name the written walls along the miss.
  for (const cy of cycles) {
    let rx = 0;
    let ry = 0;
    for (const [j, s] of cy) {
      rx += s * dirs[j]!.x * lengths[j]!;
      ry += s * dirs[j]!.y * lengths[j]!;
    }
    const miss = Math.hypot(rx, ry);
    if (miss <= SKETCH_CLOSE_TOLERANCE_IN) continue;
    const loopWritten = [...cy.keys()].filter((j) => source[j] === 'written' || pickedMeasured[j]);
    let named = loopWritten.filter(
      (j) => Math.abs(dirs[j]!.x * rx + dirs[j]!.y * ry) / miss > 1e-6,
    );
    if (named.length === 0) named = loopWritten;
    unresolved.push({
      kind: 'conflict',
      walls: named.map((j) => walls[j]!.id),
      dimensions: named.map((j) => (pickedMeasured[j] ? formatLength(lengths[j]!, 16) : written[j]!.text)),
    });
  }

  // Corners along the forest; each tree's first corner at its drawn place to scale, the first at the origin.
  const scale = inchesPerPixel ?? SKETCH_FALLBACK_INCHES_PER_PIXEL;
  const at = new Map<string, Point>();
  const origin = roots.length > 0 ? cornerById.get(roots[0]!)! : null;
  for (const c of order) {
    const p = parent.get(c);
    if (!p) {
      const px = cornerById.get(c)!;
      at.set(c, { x: (px.x - origin!.x) * scale, y: -(px.y - origin!.y) * scale });
      continue;
    }
    const base = at.get(p.from)!;
    const d = dirs[p.wall]!;
    const l = lengths[p.wall]! * p.sign;
    at.set(c, { x: base.x + d.x * l, y: base.y + d.y * l });
  }

  const solvedWalls: SolvedSketchWall[] = walls.map((w, i) => {
    const from = at.get(w.from)!;
    const l = lengths[i]!;
    return {
      id: w.id,
      fromCorner: w.from,
      toCorner: w.to,
      from,
      to: { x: from.x + dirs[i]!.x * l, y: from.y + dirs[i]!.y * l },
      lengthIn: l,
      source: source[i]!,
      dimension: pickedMeasured[i] ? null : (written[i]?.text ?? null),
    };
  });
  const openings: SolvedSketchOpening[] = input.openings.flatMap((o) => {
    const i = wallIndex.get(o.wall);
    if (i === undefined) return [];
    return [
      {
        kind: o.kind,
        wall: o.wall,
        at: o.at,
        centerIn: o.at * lengths[i]!,
        widthText: o.widthText,
        widthIn: o.widthIn,
      },
    ];
  });
  const corners = input.corners
    .filter((c) => at.has(c.id))
    .map((c) => ({ id: c.id, at: at.get(c.id)! }));
  return { corners, walls: solvedWalls, openings, unresolved, inchesPerPixel };
}
