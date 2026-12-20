// EZD-907 (S11 Markup tools, Tab: Markup, Layer row: Markup, Decisions 4 and 6; vault/build/assumptions/EZD-907.md
// Settled "Tool geometry", "Comment pin number and bubble", "Markup tab and This project row", "Offline"): the markup
// layer's pure rules, without React: the kinds and their tab groups, the This project row's counts, the dimension
// label, a markup's anchor for zoom, and which tools are on now. Geometry is stored in the reference DXF's own
// coordinates and units (Settled "Which coordinates markup is stored in"); on the device it is held in the file's
// inches (the units times the manifest's inchesPerUnit), the plan's reference points, and scaled at the store.
// EZD-2037 (Q-0916; AC-EZD-2037-2): the project's plan sketches are listed in the Markup tab with the other markup
// (group Sketches, after Cabinet tags). A sketch's geometry { shape } is in the plan's model inches, not the
// reference's: it is never scaled by the file's units, is zoomed to without the alignment, is not drawn by the markup
// layer (the plan's Sketch draws it) and is deleted with the Sketch tool, not here.
// EZD-2185 (AC-EZD-2185-1; S11 States "Offline: edits saved on device and synced"; audit 2026-12-17 N14 "markup add,
// move and delete made offline by the lock holder go into the existing offline outbox; comments stay online"): offline
// the lock holder keeps Cloud, Arrow, Text and Dimension and may delete them; comments need connection. This replaces
// EZD-907's Settled "Offline" (every tool off offline).
import {
  formatLength,
  PLAN_DISPLAY_DENOMINATOR,
  sketchPoints,
  type SketchShape,
} from '@ezdraft/geometry';

export type Pt = { x: number; y: number };

export type MarkupKind = 'cloud' | 'comment' | 'arrow' | 'text' | 'dim' | 'cabinet_tag' | 'sketch';

export type MarkupGeometry =
  | { a: Pt; b: Pt } // cloud: two corners
  | { from: Pt; to: Pt } // arrow: head at `to`
  | { from: Pt; to: Pt; length: number } // dim: the measured length, not rounded
  | { at: Pt }; // text, comment (and an EZD-917 cabinet tag)

export type Markup = {
  id: string;
  // cabinet_tag (EZD-917 adds its tool) is listed and counted here, with no tool.
  kind: MarkupKind;
  geometry: Record<string, unknown>;
  text: string | null;
  number: number | null;
  authorId: string | null;
  authorName: string | null;
  createdAt: string;
  // EZD-2037: a plan sketch's floor; null (or absent) for reference markup.
  floorId?: string | null;
  // EZD-2185: made offline and waiting on the device to be sent (not on the server yet).
  queued?: true;
};

/** The Markup tab's groups, in order (Settled "Markup tab and This project row"), then EZD-917's cabinet tags. */
export const MARKUP_GROUPS: readonly MarkupKind[] = [
  'cloud',
  'comment',
  'arrow',
  'text',
  'dim',
  'cabinet_tag',
  'sketch',
];

/** EZD-2037: a plan sketch (its geometry is in the plan's model inches). */
export const isPlanSketch = (m: Pick<Markup, 'kind'>): boolean => m.kind === 'sketch';

/** The tool bar (S11 Decision 4, without Convert, which is EZD-906's). */
export const MARKUP_TOOLS = ['pick', 'cloud', 'comment', 'arrow', 'text', 'dim'] as const;
export type MarkupTool = (typeof MARKUP_TOOLS)[number];

/** Kinds that need the edit lock (S11 Decision 6; R24 #16). Comments do not. */
export const LOCKED_KINDS: readonly MarkupKind[] = ['cloud', 'arrow', 'text', 'dim'];

export const needsLock = (kind: string): boolean =>
  (LOCKED_KINDS as readonly string[]).includes(kind);

export function groupMarkups(
  list: readonly Markup[],
): Array<{ kind: MarkupKind; items: Markup[] }> {
  return MARKUP_GROUPS.map((kind) => ({ kind, items: list.filter((m) => m.kind === kind) })).filter(
    (g) => g.items.length > 0,
  );
}

/** The This project Markup row's "{c} clouds · {p} pins" (board "2 clouds · 3 pins"). */
export function markupCounts(list: readonly Markup[]): { clouds: number; pins: number } {
  let clouds = 0;
  let pins = 0;
  for (const m of list) {
    if (m.kind === 'cloud') clouds += 1;
    else if (m.kind === 'comment') pins += 1;
  }
  return { clouds, pins };
}

/** The comment bubble's author: the first word of the name (board "Josh · 1"); empty when unknown. */
export function firstName(name: string | null): string {
  return (name ?? '').trim().split(/\s+/)[0] ?? '';
}

export const distance = (a: Pt, b: Pt): number => Math.hypot(b.x - a.x, b.y - a.y);

/** The dimension's label: the measured length at plan precision 1/2" (03g display rounding). */
export function dimLabel(length: number): string {
  return formatLength(Math.max(0, length), PLAN_DISPLAY_DENOMINATOR);
}

const isPt = (v: unknown): v is Pt =>
  typeof v === 'object' &&
  v !== null &&
  typeof (v as Pt).x === 'number' &&
  typeof (v as Pt).y === 'number';

/**
 * The geometry with every point and the dimension's length times `k`: DXF units to file inches with the manifest's
 * inchesPerUnit, and back with 1 / inchesPerUnit. Other fields are kept as they are.
 */
export function scaleGeometry(g: Record<string, unknown>, k: number): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(g)) {
    if (isPt(v)) out[key] = { x: v.x * k, y: v.y * k };
    else if (key === 'length' && typeof v === 'number') out[key] = v * k;
    else out[key] = v;
  }
  return out;
}

/** The points a markup's geometry holds (empty for an unknown shape). EZD-2037: a sketch's, along its shape. */
export function markupPoints(m: Pick<Markup, 'geometry'>): Pt[] {
  const g = m.geometry;
  const shape = g.shape as SketchShape | undefined;
  if (typeof shape === 'object' && shape !== null && typeof shape.kind === 'string') {
    try {
      return sketchPoints(shape, 8).filter(isPt);
    } catch {
      return [];
    }
  }
  return [g.a, g.b, g.from, g.to, g.at].filter(isPt);
}

/** Where a markup sits, for a zoom from the Markup tab: the middle of its points. */
export function markupAnchor(m: Pick<Markup, 'geometry'>): Pt | null {
  const pts = markupPoints(m);
  if (pts.length === 0) return null;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return {
    x: (Math.min(...xs) + Math.max(...xs)) / 2,
    y: (Math.min(...ys) + Math.max(...ys)) / 2,
  };
}

export type ToolState = { enabled: boolean; note: 'offline' | 'lock' | 'permission' | null };

/**
 * Whether a tool can be used now. Without Add markup the tools are hidden (S11 States "Permission denied"); without
 * the lock clouds, arrows, text and dimensions are off and comments stay on (S11 States "View-only"). Offline
 * (EZD-2185) comments are off with "Needs connection", and so is every tool for a viewer without the lock; the lock
 * holder keeps clouds, arrows, text and dimensions (queued on the device). Pick is always on.
 */
export function toolState(
  tool: MarkupTool,
  o: { canAdd: boolean; holdsLock: boolean; online: boolean },
): ToolState {
  if (tool === 'pick') return { enabled: true, note: null };
  if (!o.canAdd) return { enabled: false, note: 'permission' };
  if (!o.online && (!needsLock(tool) || !o.holdsLock)) return { enabled: false, note: 'offline' };
  if (needsLock(tool) && !o.holdsLock) return { enabled: false, note: 'lock' };
  return { enabled: true, note: null };
}

/** Whether the viewer may delete this markup now (Settled "Delete and edit"; EZD-2185: offline, not a comment). */
export function mayDelete(
  m: Pick<Markup, 'kind' | 'authorId'>,
  o: {
    me: string | null;
    canAdd: boolean;
    canEditModel: boolean;
    holdsLock: boolean;
    online: boolean;
  },
): boolean {
  // EZD-2037: a sketch is deleted with the plan's Sketch tool.
  if (m.kind === 'sketch') return false;
  if (m.kind === 'comment')
    return o.online && ((o.me !== null && m.authorId === o.me) || o.canEditModel);
  return o.canAdd && o.holdsLock;
}
