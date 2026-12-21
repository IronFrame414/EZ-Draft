// EZD-3012a (2.5D build spec "Model data > Cabinet": host, offset; audit reversal 2; AC-EZD-3012a-1 to -3;
// vault/build/assumptions/EZD-3012a.md): a run as its hosted cabinets give it. After EZD-3006 and EZD-3007 a cabinet's
// place is its own host and offset, so a run view gathers, for each wall face, the cabinets hosted on it, and for each
// island or peninsula run, the cabinets hosted on that run. Each row lists its members in offset order, each with its
// own x: its offset minus the view's start, never the widths before it, so a gap beside a cabinet is kept. Floor-zone
// cabinets (groups base, tall, appliance) are the base row, wall cabinets the upper row. A wall view starts at the
// wall's start on that face (offset 0) and runs along the wall; a run view starts at the run's start along its axis.
import type { CabinetHostSide, CabinetRow, ModelObject, Point } from '../schema';
import { COMPARISON_TOLERANCE_IN } from '../tolerance';
import { add, dot, sub } from '../vec';
import { wallFaceLines, wallLength, type WallObject } from '../walls/wall';
import { cabinetGroup, cabinetHost, cabinetRunKind, cabinetsOnWall } from './hosting';
import { isCabinetRunMember, type CabinetRun, type CabinetRunMember } from './run';

export type CabinetRunViewHost =
  { kind: 'wall'; wallId: string; side: CabinetHostSide } | { kind: 'run'; runId: string };

export type CabinetRunViewMember = { member: CabinetRunMember; x: number };

export type CabinetRunView = {
  host: CabinetRunViewHost;
  // The view's start point in plan and the unit direction its x runs along.
  start: Point;
  axis: Point;
  // The offset the view's x is measured from: x = offset - startOffset.
  startOffset: number;
  base: CabinetRunViewMember[];
  upper: CabinetRunViewMember[];
};

const lower = (s: string) => s.toLowerCase();

// Which row lists each member, by lower-case id (as cabinets/hosting.ts cabinetsOnWall reads the group).
function memberRows(objects: readonly ModelObject[]): Map<string, CabinetRow> {
  const rows = new Map<string, CabinetRow>();
  for (const o of objects) {
    if (o.type !== 'cabinet_run') continue;
    for (const id of o.data.attributes.base) rows.set(lower(id), 'base');
    for (const id of o.data.attributes.upper) rows.set(lower(id), 'upper');
  }
  return rows;
}

const viewRow = (m: CabinetRunMember, listed: CabinetRow): CabinetRow =>
  cabinetGroup(m, listed) === 'wall' ? 'upper' : 'base';

function wallView(wall: WallObject, side: CabinetHostSide, objects: readonly ModelObject[]) {
  const L = wallLength(wall.data.geometry);
  if (L <= COMPARISON_TOLERANCE_IN) return null;
  const { start, end } = wall.data.geometry;
  const axis = { x: (end.x - start.x) / L, y: (end.y - start.y) / L };
  const face = wallFaceLines(wall.data)[side];
  const view: CabinetRunView = {
    host: { kind: 'wall', wallId: wall.id, side },
    start: { ...face.start },
    axis,
    startOffset: 0,
    base: [],
    upper: [],
  };
  const rows = memberRows(objects);
  for (const c of cabinetsOnWall(objects, wall.id, side)) {
    if (lower(c.cabinet.data.level) !== lower(wall.data.level)) continue;
    const row = viewRow(c.cabinet, rows.get(lower(c.cabinet.id)) ?? 'base');
    view[row].push({ member: c.cabinet, x: c.offset - view.startOffset });
  }
  return view;
}

function islandView(run: CabinetRun, objects: readonly ModelObject[]): CabinetRunView {
  const view: CabinetRunView = {
    host: { kind: 'run', runId: run.id },
    start: { ...run.data.geometry.start },
    axis: { ...run.data.geometry.axis },
    startOffset: 0,
    base: [],
    upper: [],
  };
  const rows = memberRows(objects);
  const key = lower(run.id);
  const found: { member: CabinetRunMember; offset: number; row: CabinetRow }[] = [];
  for (const o of objects) {
    if (!isCabinetRunMember(o) || o.data.geometry === undefined) continue;
    const { host, offset } = o.data.geometry;
    if (host.kind !== 'run' || lower(host.runId) !== key) continue;
    if (lower(o.data.level) !== lower(run.data.level)) continue;
    found.push({ member: o, offset, row: viewRow(o, rows.get(lower(o.id)) ?? 'base') });
  }
  found.sort((a, b) => a.offset - b.offset);
  for (const f of found) view[f.row].push({ member: f.member, x: f.offset - view.startOffset });
  return view;
}

// Every run view on the level: one per wall face that hosts a cabinet (walls in model order, the left face before
// the right), then one per island or peninsula run (model order), even when nothing is hosted on it yet.
export function cabinetRunViews(objects: readonly ModelObject[], level: string): CabinetRunView[] {
  const want = lower(level);
  const views: CabinetRunView[] = [];
  const hosted = new Set<string>();
  for (const o of objects) {
    if (!isCabinetRunMember(o) || lower(o.data.level) !== want) continue;
    const host = cabinetHost(o);
    if (host?.kind === 'wall') hosted.add(`${lower(host.wallId)}|${host.side}`);
  }
  for (const o of objects) {
    if (o.type !== 'wall' || lower(o.data.level) !== want) continue;
    for (const side of ['left', 'right'] as const) {
      if (!hosted.has(`${lower(o.id)}|${side}`)) continue;
      const v = wallView(o, side, objects);
      if (v !== null) views.push(v);
    }
  }
  for (const o of objects) {
    if (o.type !== 'cabinet_run' || lower(o.data.level) !== want) continue;
    if (cabinetRunKind(o) === 'wall') continue;
    views.push(islandView(o, objects));
  }
  return views;
}

// The view a hosted member stands in, and its x there; null when the member has no host, or its host wall or run is
// not in the model on the member's level.
export function cabinetViewPlace(
  member: CabinetRunMember,
  views: readonly CabinetRunView[],
): { view: CabinetRunView; x: number } | null {
  const key = lower(member.id);
  for (const view of views)
    for (const row of [view.base, view.upper])
      for (const m of row) if (lower(m.member.id) === key) return { view, x: m.x };
  return null;
}

// A row of a run as the layout reads it: the run's own list, each member with its x along the run's axis from the
// run's start. A hosted member's x comes from its view: its two ends in plan, projected onto the run's axis, the
// nearer one (so a run drawn against its wall's direction reads the same box). A member with no host (or whose host
// is gone) stands just after the member before it in the list, as runs always have. Sorted by x, ties in list order.
export function cabinetRunRowPlaces(
  run: CabinetRun,
  row: CabinetRow,
  objects: readonly ModelObject[],
  views: readonly CabinetRunView[] = cabinetRunViews(objects, run.data.level),
): CabinetRunViewMember[] {
  const byId = new Map(objects.map((o) => [lower(o.id), o]));
  const { start, axis } = run.data.geometry;
  const out: CabinetRunViewMember[] = [];
  let cursor = 0;
  for (const id of run.data.attributes[row]) {
    const m = byId.get(lower(id));
    if (m === undefined || !isCabinetRunMember(m)) continue;
    const w = m.data.attributes.width;
    const place = cabinetHost(m) === null ? null : cabinetViewPlace(m, views);
    let x = cursor;
    if (place !== null) {
      const near = add(place.view.start, place.view.axis, place.x);
      const far = add(near, place.view.axis, w);
      x = Math.min(dot(sub(near, start), axis), dot(sub(far, start), axis));
    }
    out.push({ member: m, x });
    cursor = x + w;
  }
  return out
    .map((p, i) => ({ p, i }))
    .sort((a, b) => a.p.x - b.p.x || a.i - b.i)
    .map(({ p }) => p);
}

// EZD-3012b (ticket spec_ref "Switch every reader of cabinetRowMembers and cabinetBoxPosition to the view"): a row's
// members as the run view places them, in x order (cabinetRunRowPlaces). A member with no host keeps its list place.
export function cabinetRunRowMembers(
  run: CabinetRun,
  row: CabinetRow,
  objects: readonly ModelObject[],
  views: readonly CabinetRunView[] = cabinetRunViews(objects, run.data.level),
): CabinetRunMember[] {
  return cabinetRunRowPlaces(run, row, objects, views).map((p) => p.member);
}

// "Box 3 of 5" read from the run view: the box's place among the boxes of its row in x order (fillers, panels and
// the other row are not counted); null when the id is not a box in this run.
export function cabinetRunBoxPosition(
  run: CabinetRun,
  boxId: string,
  objects: readonly ModelObject[],
  views: readonly CabinetRunView[] = cabinetRunViews(objects, run.data.level),
): { row: CabinetRow; n: number; of: number } | null {
  const key = lower(boxId);
  for (const row of ['base', 'upper'] as const) {
    const boxes = cabinetRunRowMembers(run, row, objects, views).filter(
      (o) => o.type === 'cabinet_box',
    );
    const i = boxes.findIndex((o) => lower(o.id) === key);
    if (i >= 0) return { row, n: i + 1, of: boxes.length };
  }
  return null;
}

// The run views of each level, built once per level on first ask (for readers that walk every run of the model).
export function cabinetRunViewsByLevel(
  objects: readonly ModelObject[],
): (level: string) => readonly CabinetRunView[] {
  const cache = new Map<string, CabinetRunView[]>();
  return (level) => {
    const key = lower(level);
    let views = cache.get(key);
    if (views === undefined) {
      views = cabinetRunViews(objects, level);
      cache.set(key, views);
    }
    return views;
  };
}
