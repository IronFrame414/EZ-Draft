// EZD-718 (09h Revision rules "Changed objects clouded with delta tag automatically; revision block and log update on
// each sheet"; S13 Rail "Revision cloud | Manual cloud. | Clouds on changed objects are automatic"; Q-0200 "clouds can
// also be added or removed by hand"; board S13Sheets "Δ1", "Clouded in Rev 1"; vault/build/assumptions/EZD-718.md
// Settled rows "Which objects count as changed", "Which clouds a sheet shows", "Clouds added or removed by hand"):
// the clouds the open sheet shows for the revision being drafted, and which sheets carry one. Pure: browser and
// server.
// - The changed objects are the server's draft (public.revision_draft_objects): saved changes since the last sent
//   revision, less undone ones. No clouds before Rev 0.
// - An automatic cloud surrounds a changed object in every viewport that draws it (each viewport is a column of the
//   drawing area, lib/sheets/viewport.ts viewportAreas), found from the sheet drawing's own markup (packages/geometry
//   drawing/sheet-svg.ts: every element carries data-object-id), and around a changed sheet note on its sheet.
// - A manual cloud (the sheet rail's) shows the revision it was drawn in; one stored before carries none and shows
//   the revision being drafted.
// - An automatic cloud removed by hand is hidden for that revision only (the permit set's hiddenClouds).
import {
  type HiddenCloud,
  type Point,
  type SheetAnnotation,
  type SheetSetData,
  type SheetSize,
  NOTE_PAPER_SIZE,
  PAPER_SIZE_IN,
  REVISION_DELTA_PAPER_IN,
} from '@ezdraft/geometry';
import type { ObjectValue } from '../outbox/model-api';
import { sheetDrawingArea } from './sheet-set';
import { viewShows, viewportAreas, type SheetViewport } from './viewport';
import { shownOnRcp } from './rcp-kinds';
import { isRcpSheet } from './fixture-schedule-table';

export type PaperRect = { x0: number; y0: number; x1: number; y1: number };

export type SheetCloud = {
  // The changed object's or note's id (automatic), or the cloud note's id (manual).
  id: string;
  source: 'auto' | 'manual';
  boundary: Point[];
  // The delta tag's centre, paper inches.
  tag: Point;
  // The number the delta shows; null for a manual cloud drawn before Rev 0 (no delta).
  rev: number | null;
};

// How far a cloud stands off what it marks, and its smallest side, paper inches.
export const CLOUD_OFFSET_IN = 0.25;
export const CLOUD_MIN_SIDE_IN = 0.75;

const NUM = /-?\d*\.?\d+(?:e[-+]?\d+)?/gi;
const nums = (s: string): number[] => (s.match(NUM) ?? []).map(Number).filter(Number.isFinite);
const attr = (attrs: string, name: string): string | null => {
  const m = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs);
  return m === null ? null : m[1]!;
};

// The paper points of one sheet-svg element (line ends, polygon corners, path end points, text anchors).
function elementPoints(tag: string, attrs: string): Point[] {
  if (tag === 'line') {
    const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map((n) => Number(attr(attrs, n)));
    return [x1, y1, x2, y2].every((v) => Number.isFinite(v))
      ? [
          { x: x1!, y: y1! },
          { x: x2!, y: y2! },
        ]
      : [];
  }
  if (tag === 'text') {
    const x = Number(attr(attrs, 'x'));
    const y = Number(attr(attrs, 'y'));
    return Number.isFinite(x) && Number.isFinite(y) ? [{ x, y }] : [];
  }
  if (tag === 'polygon') {
    const v = nums(attr(attrs, 'points') ?? '');
    const out: Point[] = [];
    for (let i = 0; i + 1 < v.length; i += 2) out.push({ x: v[i]!, y: v[i + 1]! });
    return out;
  }
  if (tag === 'path') {
    // sheet-svg paths are "M x y", "L x y" and "A r r 0 large 0 x y" commands: the points are each command's last
    // pair (an arc's radius is not a point).
    const out: Point[] = [];
    for (const cmd of (attr(attrs, 'd') ?? '').match(/[MLA][^MLA]*/g) ?? []) {
      const v = nums(cmd.slice(1));
      if (v.length >= 2) out.push({ x: v[v.length - 2]!, y: v[v.length - 1]! });
    }
    return out;
  }
  return [];
}

/**
 * Each object's paper bounds in the sheet drawing, per viewport column (`columns`, left to right; an element in no
 * column is left out): one entry per object and column it is drawn in.
 */
export function drawnObjectBounds(
  markup: string,
  columns: readonly { x: number; width: number }[],
): { id: string; column: number; rect: PaperRect }[] {
  const found = new Map<string, { id: string; column: number; rect: PaperRect }>();
  for (const m of markup.matchAll(/<(line|path|polygon|text)\b([^>]*)>/g)) {
    const attrs = m[2]!;
    const rawId = attr(attrs, 'data-object-id');
    if (rawId === null || rawId === '') continue;
    const id = rawId.toLowerCase();
    for (const p of elementPoints(m[1]!, attrs)) {
      const column = columns.findIndex((c) => p.x >= c.x && p.x <= c.x + c.width);
      if (column < 0) continue;
      const key = `${id}\u0000${column}`;
      const hit = found.get(key);
      if (hit === undefined)
        found.set(key, { id, column, rect: { x0: p.x, y0: p.y, x1: p.x, y1: p.y } });
      else
        hit.rect = {
          x0: Math.min(hit.rect.x0, p.x),
          y0: Math.min(hit.rect.y0, p.y),
          x1: Math.max(hit.rect.x1, p.x),
          y1: Math.max(hit.rect.y1, p.y),
        };
    }
  }
  return [...found.values()];
}

/** A cloud's outline around `rect`: the rectangle stood off by CLOUD_OFFSET_IN, at least CLOUD_MIN_SIDE_IN a side. */
export function cloudAround(rect: PaperRect): Point[] {
  const cx = (rect.x0 + rect.x1) / 2;
  const cy = (rect.y0 + rect.y1) / 2;
  const hw = Math.max((rect.x1 - rect.x0) / 2 + CLOUD_OFFSET_IN, CLOUD_MIN_SIDE_IN / 2);
  const hh = Math.max((rect.y1 - rect.y0) / 2 + CLOUD_OFFSET_IN, CLOUD_MIN_SIDE_IN / 2);
  return [
    { x: cx - hw, y: cy - hh },
    { x: cx + hw, y: cy - hh },
    { x: cx + hw, y: cy + hh },
    { x: cx - hw, y: cy + hh },
  ];
}

/** The delta tag's place: on the outline's top-right corner. */
export function tagOf(boundary: readonly Point[]): Point {
  let x = -Infinity;
  let y = Infinity;
  for (const p of boundary) {
    x = Math.max(x, p.x);
    y = Math.min(y, p.y);
  }
  return { x, y };
}

/** The delta triangle's corners on paper (y down): equilateral, REVISION_DELTA_PAPER_IN a side, point up. */
export function deltaTriangle(at: Point, side = REVISION_DELTA_PAPER_IN): [Point, Point, Point] {
  const h = (side * Math.sqrt(3)) / 2;
  return [
    { x: at.x, y: at.y - (2 * h) / 3 },
    { x: at.x + side / 2, y: at.y + h / 3 },
    { x: at.x - side / 2, y: at.y + h / 3 },
  ];
}

/**
 * The automatic clouds of one printed sheet: around each object of `delta` (less `hidden`) in each viewport that
 * draws it, from the viewports' paper bounds per object (`rects`, one map per viewport).
 */
export function printedClouds(
  rects: readonly ReadonlyMap<string, PaperRect>[],
  delta: readonly string[],
  hidden: ReadonlySet<string>,
  rev: number,
): SheetCloud[] {
  const want = new Set(delta.map((d) => d.toLowerCase()));
  for (const h of hidden) want.delete(h);
  const out: SheetCloud[] = [];
  for (const m of rects)
    for (const [id, rect] of m) {
      if (!want.has(id.toLowerCase())) continue;
      const boundary = cloudAround(rect);
      out.push({ id: id.toLowerCase(), source: 'auto', boundary, tag: tagOf(boundary), rev });
    }
  return out;
}

const NOTE_IN = PAPER_SIZE_IN[NOTE_PAPER_SIZE];

// A sheet note's paper bounds, near enough to cloud it (a text's lines at the note size, a keynote square, a callout
// bubble).
function noteRect(a: SheetAnnotation): PaperRect | null {
  if (a.kind === 'cloud') return null;
  const { x, y } = a.at;
  if (a.kind === 'text') {
    const lines = a.text.split('\n');
    const w = Math.max(...lines.map((l) => [...l].length)) * NOTE_IN * 0.6;
    return {
      x0: x - w / 2,
      y0: y - NOTE_IN,
      x1: x + w / 2,
      y1: y + NOTE_IN * 1.4 * (lines.length - 1),
    };
  }
  const r = a.kind === 'keynote' ? 0.15 : 0.3;
  return { x0: x - r, y0: y - r, x1: x + r, y1: y + r };
}

/** The ids hidden by hand for revision `rev`. */
export function hiddenCloudIds(
  data: Pick<SheetSetData, 'hiddenClouds'> | null,
  rev: number,
): Set<string> {
  const out = new Set<string>();
  for (const h of data?.hiddenClouds ?? []) if (h.rev === rev) out.add(h.id.toLowerCase());
  return out;
}

/**
 * EZD-2174 (AC-EZD-2174-1): the clouds a sheet's notes carry, shared by the Sheets preview (sheetClouds) and every
 * print of the sheet (the permit set PDF, the client sheet images and the DXF, pdf-export/revision-print.ts), so they
 * stand at the same place with the same delta: an automatic cloud around each note of `annotations` whose id is in
 * `changed` (ids lower case, those hidden for the revision already left out), only for Rev 1 or later, then each
 * manual cloud with the revision it was drawn in (one stored before carries none and shows `rev`); no delta before
 * Rev 1.
 */
export function annotationClouds(
  annotations: readonly SheetAnnotation[],
  changed: ReadonlySet<string>,
  rev: number | null,
): SheetCloud[] {
  const out: SheetCloud[] = [];
  if (rev !== null && rev >= 1)
    for (const a of annotations) {
      const r = noteRect(a);
      if (r === null || !changed.has(a.id.toLowerCase())) continue;
      const boundary = cloudAround(r);
      out.push({ id: a.id.toLowerCase(), source: 'auto', boundary, tag: tagOf(boundary), rev });
    }
  for (const a of annotations) {
    if (a.kind !== 'cloud') continue;
    const shown = a.rev ?? rev;
    out.push({
      id: a.id,
      source: 'manual',
      boundary: a.boundary,
      tag: tagOf(a.boundary),
      rev: shown !== null && shown >= 1 ? shown : null,
    });
  }
  return out;
}

/**
 * The open sheet's clouds: an automatic one around each changed object the drawing shows (per viewport) and each
 * changed note on the sheet, less those hidden for `rev`, then the sheet's manual clouds. `rev` is the revision being
 * drafted; null before Rev 0 (no automatic clouds).
 */
export function sheetClouds(input: {
  markup: string | null;
  size: SheetSize;
  viewportCount: number;
  annotations: readonly SheetAnnotation[];
  draft: readonly string[];
  hidden: ReadonlySet<string>;
  rev: number | null;
}): SheetCloud[] {
  const out: SheetCloud[] = [];
  const rev = input.rev;
  const changed = new Set(input.draft.map((id) => id.toLowerCase()));
  for (const id of input.hidden) changed.delete(id);
  if (rev !== null && rev >= 1) {
    const columns = viewportAreas(sheetDrawingArea(input.size), Math.max(1, input.viewportCount));
    if (input.markup !== null && changed.size > 0)
      for (const b of drawnObjectBounds(input.markup, columns)) {
        if (!changed.has(b.id)) continue;
        const boundary = cloudAround(b.rect);
        out.push({ id: b.id, source: 'auto', boundary, tag: tagOf(boundary), rev });
      }
  }
  out.push(...annotationClouds(input.annotations, changed, rev));
  return out;
}

/**
 * The sheets (numbers, in `sheets` order) that carry a cloud for the draft: a sheet note changed on it, or a changed
 * object on the floor one of its plan or elevation viewports draws, in a status its view shows (the RCP sheet only
 * what the RCP draws). A removed object is left to the sheets of the frozen version; a sheet's manual clouds count
 * once they show the draft's number.
 */
export function cloudedSheets(input: {
  sheets: readonly string[];
  viewportsOf: (sheet: string) => readonly Pick<SheetViewport, 'kind' | 'level' | 'view'>[];
  objects: ReadonlyMap<string, ObjectValue>;
  // The lowest floor's id (a viewport naming no floor draws it).
  lowest: string | null;
  annotations: readonly SheetAnnotation[];
  draft: readonly string[];
  hidden: ReadonlySet<string>;
  rev: number | null;
  // The draft's removed objects (ids lower case; `objects` holds them as they were). Their clouds are placed only in
  // a sheet's plain plan viewports (`placesRemoved`: not the RCP, electrical or trade layouts), so only those sheets
  // carry their Δ.
  removed?: ReadonlySet<string>;
  placesRemoved?: (sheet: string) => boolean;
}): string[] {
  const { rev } = input;
  if (rev === null || rev < 1) return [];
  const changed = new Set(input.draft.map((id) => id.toLowerCase()));
  for (const id of input.hidden) changed.delete(id);
  const { lowest } = input;
  const byLower = new Map<string, ObjectValue>();
  for (const [id, v] of input.objects) byLower.set(id.toLowerCase(), v);
  return input.sheets.filter((sheet) => {
    for (const a of input.annotations) {
      if (a.sheet !== sheet) continue;
      if (a.kind === 'cloud' ? (a.rev ?? rev) === rev : changed.has(a.id.toLowerCase()))
        return true;
    }
    const vps = input.viewportsOf(sheet).filter((v) => v.kind === 'plan' || v.kind === 'elevation');
    if (vps.length === 0) return false;
    for (const id of changed) {
      const o = byLower.get(id);
      if (o === undefined || o.type === 'floor') continue;
      const gone = input.removed?.has(id) === true;
      if (gone && input.placesRemoved?.(sheet) !== true) continue;
      const level = (o.data as { level?: unknown }).level;
      if (typeof level !== 'string') continue;
      const status = (o.data as { status?: unknown }).status;
      if (isRcpSheet(sheet) && !shownOnRcp(o.type, o.data)) continue;
      if (
        vps.some(
          (v) =>
            (!gone || v.kind === 'plan') &&
            (v.level ?? lowest)?.toLowerCase() === level.toLowerCase() &&
            viewShows(v.view, status),
        )
      )
        return true;
    }
    return false;
  });
}

/** The set's data with the automatic cloud on `id` hidden for `rev`, or null when it already is. */
export function hideCloud(data: SheetSetData, rev: number, id: string): SheetSetData | null {
  const key = id.toLowerCase();
  const list: HiddenCloud[] = data.hiddenClouds ?? [];
  if (list.some((h) => h.rev === rev && h.id.toLowerCase() === key)) return null;
  // Entries for earlier revisions no longer show anything; they go.
  return { ...data, hiddenClouds: [...list.filter((h) => h.rev >= rev), { rev, id: key }] };
}

/** The set's data with the draft row's note for `rev` (an empty note removes it), or null when unchanged. */
export function withRevisionNote(
  data: SheetSetData,
  rev: number,
  text: string,
): SheetSetData | null {
  const typed = text.trim();
  const now = data.revisionNote?.rev === rev ? data.revisionNote.text : '';
  if (typed === now) return null;
  const { revisionNote: _drop, ...rest } = data;
  void _drop;
  return typed === '' ? rest : { ...rest, revisionNote: { rev, text: typed } };
}

/** The draft row's note for `rev` ('' when none). */
export function revisionNoteFor(
  data: Pick<SheetSetData, 'revisionNote'> | null,
  rev: number,
): string {
  return data?.revisionNote?.rev === rev ? data.revisionNote.text : '';
}
