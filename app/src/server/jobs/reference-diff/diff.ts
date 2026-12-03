// EZD-909a (phase-09 EZD-909a; S11 Decisions 9 "A change is an entity added or removed, geometry moved more than the
// tolerance ..., or a text or dimension value changed"; vault/build/assumptions/EZD-909a.md Settled "The tolerance
// contradiction", "When it runs"): the change list between two versions of a reference, from the drawn entities of
// each file (reference-dxf/convert.ts readReferenceEntities). Entities pair only within the same space, layer and type.
// 1. Handles, when every entity of both files keeps one: a pair with an equal value and geometry within the
//    tolerance is unchanged; a text or dim with another value is changed; otherwise it moved.
// 2. Same value, shape and name, every point within the tolerance of its counterpart: unchanged.
// 3. Same value, shape and name (03g 1/64" on shape numbers and on the points relative to the first), paired
//    greedily nearest first: moved when the displacement is more than the tolerance, else unchanged.
// 4. Text and dims whose first point is within the tolerance with a different value: changed, nearest first.
// 5. The rest: removed (old file) or added (new file).
// The tolerance test is inclusive: a displacement exactly at the tolerance is not a change. The lookups of steps 2
// and 4 use a uniform grid on the first point (no new dependency); step 3 buckets by shape.
import { COMPARISON_TOLERANCE_IN } from '@ezdraft/geometry';
import type { ReferenceEntity } from '../reference-dxf/convert';

export type ChangeKind = 'added' | 'removed' | 'moved' | 'changed';

export type EntityRef = { index: number; handle: string | null };

export type ReferenceChange = {
  id: string;
  kind: ChangeKind;
  space: number;
  layer: string;
  type: string;
  old: EntityRef | null;
  new: EntityRef | null;
  // Moves only: the displacement in inches and its unit direction.
  distance?: number;
  direction?: { x: number; y: number };
  // Changed only: the text or dimension values.
  oldValue?: string | null;
  newValue?: string | null;
};

export type DiffPair = { old: number; new: number };

export type ReferenceDiff = {
  changes: ReferenceChange[];
  // Whether step 1 ran (both files keep every handle).
  byHandle: boolean;
};

// Text and dims carry a value; a different value is a change (S11 Decisions 9).
const VALUE_TYPES = new Set(['TEXT', 'MTEXT', 'DIMENSION']);

const EPS = COMPARISON_TOLERANCE_IN;

const groupKey = (e: ReferenceEntity) => `${e.space}\u0000${e.layer}\u0000${e.type}`;

function sameShape(a: ReferenceEntity, b: ReferenceEntity): boolean {
  if (a.name !== b.name || a.value !== b.value) return false;
  if (a.shape.length !== b.shape.length || a.points.length !== b.points.length) return false;
  for (let i = 0; i < a.shape.length; i++) if (Math.abs(a.shape[i] - b.shape[i]) > EPS) return false;
  if (a.points.length === 0) return true;
  const a0 = a.points[0];
  const b0 = b.points[0];
  for (let i = 1; i < a.points.length; i++) {
    if (Math.abs(a.points[i].x - a0.x - (b.points[i].x - b0.x)) > EPS) return false;
    if (Math.abs(a.points[i].y - a0.y - (b.points[i].y - b0.y)) > EPS) return false;
  }
  return true;
}

// Every point within the tolerance of its counterpart, with equal shape numbers and name. Values are compared by
// the caller.
function sameGeometry(a: ReferenceEntity, b: ReferenceEntity, tol: number): boolean {
  if (a.name !== b.name) return false;
  if (a.shape.length !== b.shape.length || a.points.length !== b.points.length) return false;
  for (let i = 0; i < a.shape.length; i++) if (Math.abs(a.shape[i] - b.shape[i]) > EPS) return false;
  for (let i = 0; i < a.points.length; i++) {
    if (!within(a.points[i], b.points[i], tol)) return false;
  }
  return true;
}

// Inclusive, with room for float error only (a move exactly at the tolerance is not a change).
const within = (p: { x: number; y: number }, q: { x: number; y: number }, tol: number) =>
  Math.hypot(p.x - q.x, p.y - q.y) <= tol + 1e-9;

// The largest point displacement from a to b, as a vector.
function displacement(a: ReferenceEntity, b: ReferenceEntity): { x: number; y: number } {
  let best = { x: 0, y: 0 };
  let bestLen = -1;
  const n = Math.min(a.points.length, b.points.length);
  for (let i = 0; i < n; i++) {
    const v = { x: b.points[i].x - a.points[i].x, y: b.points[i].y - a.points[i].y };
    const len = Math.hypot(v.x, v.y);
    if (len > bestLen + 1e-9) {
      best = v;
      bestLen = len;
    }
  }
  return best;
}

const anchorDistance = (a: ReferenceEntity, b: ReferenceEntity) =>
  a.points.length === 0 || b.points.length === 0
    ? Infinity
    : Math.hypot(a.points[0].x - b.points[0].x, a.points[0].y - b.points[0].y);

// A uniform grid of entity positions (their first point), by group.
class Grid {
  private cells = new Map<string, number[]>();
  constructor(
    private readonly size: number,
    private readonly list: readonly ReferenceEntity[],
  ) {}
  private cell(group: string, x: number, y: number) {
    return `${group}\u0000${Math.floor(x / this.size)}\u0000${Math.floor(y / this.size)}`;
  }
  add(i: number): void {
    const e = this.list[i];
    const p = e.points[0];
    if (!p) return;
    const key = this.cell(groupKey(e), p.x, p.y);
    const cell = this.cells.get(key);
    if (cell) cell.push(i);
    else this.cells.set(key, [i]);
  }
  // Candidates whose first point may lie within `reach` of the entity's first point.
  near(e: ReferenceEntity, reach: number): number[] {
    const p = e.points[0];
    if (!p) return [];
    const group = groupKey(e);
    const out: number[] = [];
    const x0 = Math.floor((p.x - reach) / this.size);
    const x1 = Math.floor((p.x + reach) / this.size);
    const y0 = Math.floor((p.y - reach) / this.size);
    const y1 = Math.floor((p.y + reach) / this.size);
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const cell = this.cells.get(`${group}\u0000${x}\u0000${y}`);
        if (cell) out.push(...cell);
      }
    }
    return out;
  }
}

// Step 3 buckets: entities whose shape may match share a key (shape numbers and relative points rounded to 1/16").
function shapeKey(e: ReferenceEntity): string {
  const r = (v: number) => Math.round(v * 16);
  const parts = [groupKey(e), e.name ?? '', e.value ?? '', String(e.points.length), ...e.shape.map(r)];
  const p0 = e.points[0];
  if (p0) for (let i = 1; i < e.points.length; i++) parts.push(`${r(e.points[i].x - p0.x)},${r(e.points[i].y - p0.y)}`);
  return parts.join('\u0001');
}

// At most this many candidate pairs in one shape bucket; a larger bucket's entities stay unpaired (added/removed).
const MAX_BUCKET_PAIRS = 2_000_000;

export function diffReferenceEntities(
  oldList: readonly ReferenceEntity[],
  newList: readonly ReferenceEntity[],
  toleranceIn: number,
): ReferenceDiff {
  const tol = Math.max(0, toleranceIn);
  const oldDone = new Uint8Array(oldList.length);
  const newDone = new Uint8Array(newList.length);
  const changes: ReferenceChange[] = [];
  const ref = (e: ReferenceEntity): EntityRef => ({ index: e.index, handle: e.handle });
  const base = (kind: ChangeKind, o: ReferenceEntity | null, n: ReferenceEntity | null): ReferenceChange => {
    const e = (o ?? n)!;
    return {
      id: `${kind}:${e.space}:${e.layer}:${e.type}:${o ? o.index : ''}:${n ? n.index : ''}`,
      kind,
      space: e.space,
      layer: e.layer,
      type: e.type,
      old: o ? ref(o) : null,
      new: n ? ref(n) : null,
    };
  };
  const moved = (o: ReferenceEntity, n: ReferenceEntity) => {
    const v = displacement(o, n);
    const d = Math.hypot(v.x, v.y);
    changes.push({ ...base('moved', o, n), distance: d, direction: d > 0 ? { x: v.x / d, y: v.y / d } : { x: 0, y: 0 } });
  };
  const changed = (o: ReferenceEntity, n: ReferenceEntity) =>
    changes.push({ ...base('changed', o, n), oldValue: o.value, newValue: n.value });

  // 1. Handles.
  const byHandle =
    oldList.length > 0 &&
    newList.length > 0 &&
    oldList.every((e) => e.handle !== null) &&
    newList.every((e) => e.handle !== null);
  if (byHandle) {
    const newOf = new Map<string, number>();
    newList.forEach((e, i) => newOf.set(e.handle!, i));
    oldList.forEach((o, i) => {
      const j = newOf.get(o.handle!);
      if (j === undefined) return;
      const n = newList[j];
      if (newDone[j] || groupKey(n) !== groupKey(o)) return;
      oldDone[i] = 1;
      newDone[j] = 1;
      if (VALUE_TYPES.has(o.type) && o.value !== n.value) changed(o, n);
      else if (!sameGeometry(o, n, tol) || o.value !== n.value) moved(o, n);
    });
  }

  // 2. Unchanged within the tolerance, nearest first.
  const cell = Math.max(tol, EPS) * 2;
  const grid = new Grid(cell, newList);
  newList.forEach((_, j) => {
    if (!newDone[j]) grid.add(j);
  });
  oldList.forEach((o, i) => {
    if (oldDone[i]) return;
    let best = -1;
    let bestD = Infinity;
    for (const j of grid.near(o, tol)) {
      if (newDone[j]) continue;
      const n = newList[j];
      if (n.value !== o.value || !sameGeometry(o, n, tol)) continue;
      const d = anchorDistance(o, n);
      if (d < bestD) {
        best = j;
        bestD = d;
      }
    }
    if (best >= 0) {
      oldDone[i] = 1;
      newDone[best] = 1;
    }
  });

  // 3. Same shape anywhere: moved, nearest first.
  const buckets = new Map<string, { olds: number[]; news: number[] }>();
  const bucket = (k: string) => {
    let b = buckets.get(k);
    if (!b) {
      b = { olds: [], news: [] };
      buckets.set(k, b);
    }
    return b;
  };
  oldList.forEach((o, i) => {
    if (!oldDone[i] && o.points.length > 0) bucket(shapeKey(o)).olds.push(i);
  });
  newList.forEach((n, j) => {
    if (!newDone[j] && n.points.length > 0) bucket(shapeKey(n)).news.push(j);
  });
  for (const { olds, news } of buckets.values()) {
    if (olds.length === 0 || news.length === 0 || olds.length * news.length > MAX_BUCKET_PAIRS) continue;
    const pairs: Array<{ i: number; j: number; d: number }> = [];
    for (const i of olds) {
      for (const j of news) {
        if (sameShape(oldList[i], newList[j])) pairs.push({ i, j, d: anchorDistance(oldList[i], newList[j]) });
      }
    }
    pairs.sort((x, y) => x.d - y.d || x.i - y.i || x.j - y.j);
    for (const { i, j } of pairs) {
      if (oldDone[i] || newDone[j]) continue;
      oldDone[i] = 1;
      newDone[j] = 1;
      if (!sameGeometry(oldList[i], newList[j], tol)) moved(oldList[i], newList[j]);
    }
  }

  // 4. Text and dims at the same place with another value: changed, nearest first.
  const valueGrid = new Grid(cell, newList);
  newList.forEach((n, j) => {
    if (!newDone[j] && VALUE_TYPES.has(n.type)) valueGrid.add(j);
  });
  const pairs: Array<{ i: number; j: number; d: number }> = [];
  oldList.forEach((o, i) => {
    if (oldDone[i] || !VALUE_TYPES.has(o.type)) return;
    for (const j of valueGrid.near(o, tol)) {
      const n = newList[j];
      if (newDone[j] || n.value === o.value) continue;
      if (!within(o.points[0], n.points[0], tol)) continue;
      pairs.push({ i, j, d: anchorDistance(o, n) });
    }
  });
  pairs.sort((x, y) => x.d - y.d || x.i - y.i || x.j - y.j);
  for (const { i, j } of pairs) {
    if (oldDone[i] || newDone[j]) continue;
    oldDone[i] = 1;
    newDone[j] = 1;
    changed(oldList[i], newList[j]);
  }

  // 5. The rest.
  oldList.forEach((o, i) => {
    if (!oldDone[i]) changes.push(base('removed', o, null));
  });
  newList.forEach((n, j) => {
    if (!newDone[j]) changes.push(base('added', null, n));
  });
  return { changes, byHandle };
}
