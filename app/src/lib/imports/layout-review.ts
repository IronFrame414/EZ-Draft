// EZD-3152 (decision "Spec Q3. Layout import": "a review step where the user confirms or corrects before it becomes
// the model"; 2.5D build spec "Starting a model" item 2: walls are "detected automatically and then confirmed";
// AC-EZD-3152-1..3): the layout import's review, shared by the browser, the server and EZD-3153's Confirm.
//   - layoutItems turns a sketch read (EZD-3150) into the import_session items of a layout session. The model's own
//     names can be 64 characters of any kind and openings have none, so every item gets its own short id (c1, w1,
//     o1, d1), which import_review_item accepts, and the names inside are rewritten to them.
//   - A correction is the item's saved review row: a deleted wall or opening is decision rejected; a typed wall
//     length is the fix { lengthIn, text }; an opening's kind is the fix { kind }.
//   - solveLayoutReview applies the corrections and solves the layout again with the EZD-3151 solver. A typed length
//     becomes the wall's written dimension and replaces every read dimension of that wall; a deleted wall takes its
//     openings and dimensions with it. Missing dimensions and conflicts block Confirm; a dimension the solver could
//     not place on one wall (an overall span) is only a note (vault/build/assumptions/EZD-3152.md).
// EZD-3154 (spec "Starting a model" item 2; AC-EZD-3154-1, -2): a layout read as drawn to scale carries the underlay's
// scale (LayoutReviewData.scale), so the solver measures the walls with no written dimension and lists each written
// length that differs from its measured one by more than the company's tolerance (mismatches, not blocking Confirm).
// The fix { use: 'measured' } is the user's pick of the measured value; a typed length is not checked against it.
// Pure: no React, no Supabase, no zod.
import {
  parseLength,
  solveSketchLayout,
  type SketchSolveDimension,
  type SketchSolveInput,
  type SketchSolveScale,
  type SketchUnresolved,
  type SolvedSketchLayout,
} from '@ezdraft/geometry';
import {
  SKETCH_OPENING_KINDS,
  SKETCH_TEXT_MAX,
  type SketchLayout,
  type SketchMeasures,
  type SketchOpeningKind,
} from '../sketch/sketch-read';

export type LayoutCornerItem = { id: string; type: 'layout_corner'; x: number; y: number };
export type LayoutWallItem = {
  id: string;
  type: 'layout_wall';
  number: number;
  from: string;
  to: string;
};
export type LayoutOpeningItem = {
  id: string;
  type: 'layout_opening';
  number: number;
  kind: SketchOpeningKind;
  wall: string;
  at: number;
  widthText: string | null;
  widthIn: number | null;
};
export type LayoutDimensionItem = {
  id: string;
  type: 'layout_dimension';
  text: string;
  inches: number | null;
  measures: SketchMeasures;
};
export type LayoutItem = LayoutCornerItem | LayoutWallItem | LayoutOpeningItem | LayoutDimensionItem;

export type LayoutWallFix = { lengthIn: number; text: string };
export type LayoutOpeningFix = { kind: SketchOpeningKind };
/** EZD-3154: the wall takes its measured length (drawn length times the scale) over the written one. */
export type LayoutMeasuredFix = { use: 'measured' };
export type LayoutFix = LayoutWallFix | LayoutOpeningFix | LayoutMeasuredFix;
/** One item's saved correction: deleted (decision rejected) and its fix. */
export type LayoutCorrection = { deleted: boolean; fix: LayoutFix | null };
export type LayoutCorrections = Readonly<Record<string, LayoutCorrection>>;
/** One correction as save_import_review takes it. */
export type LayoutChange = { item_id: string; decision: 'rejected' | null; fix: LayoutFix | null };

/** The layout part of a review read (server/imports/review.ts). */
export type LayoutReviewData = {
  items: LayoutItem[];
  corrections: Record<string, LayoutCorrection>;
  /** A short-lived link to the plan image the layout was read from; null when it cannot be signed. */
  imageUrl: string | null;
  /** EZD-3154: the scale of a scan read as drawn to scale; absent or null for a hand sketch. */
  scale?: LayoutScale | null;
};

/** EZD-3154: a drawn-to-scale layout's scale and the company's measurement tolerance. */
export type LayoutScale = { inchesPerPixel: number; toleranceIn: number };

/** EZD-3154: the session summary of a layout read as drawn to scale: { scale: { inchesPerPixel } }. */
export function layoutSummaryScale(summary: unknown): number | null {
  if (typeof summary !== 'object' || summary === null) return null;
  const scale = (summary as { scale?: unknown }).scale;
  if (typeof scale !== 'object' || scale === null) return null;
  const ipp = (scale as { inchesPerPixel?: unknown }).inchesPerPixel;
  return finite(ipp) && ipp > 0 ? ipp : null;
}

/** The session items of a sketch read, with short ids of their own. */
export function layoutItems(read: SketchLayout): LayoutItem[] {
  const corner = new Map(read.corners.map((c, i) => [c.id, `c${i + 1}`] as const));
  const wall = new Map(read.walls.map((w, i) => [w.id, `w${i + 1}`] as const));
  const items: LayoutItem[] = [];
  read.corners.forEach((c, i) => items.push({ id: `c${i + 1}`, type: 'layout_corner', x: c.x, y: c.y }));
  read.walls.forEach((w, i) =>
    items.push({
      id: `w${i + 1}`,
      type: 'layout_wall',
      number: i + 1,
      from: corner.get(w.from) ?? w.from,
      to: corner.get(w.to) ?? w.to,
    }),
  );
  read.openings.forEach((o, i) =>
    items.push({
      id: `o${i + 1}`,
      type: 'layout_opening',
      number: i + 1,
      kind: o.kind,
      wall: wall.get(o.wall) ?? o.wall,
      at: o.at,
      widthText: o.widthText,
      widthIn: o.widthIn,
    }),
  );
  read.dimensions.forEach((d, i) =>
    items.push({
      id: `d${i + 1}`,
      type: 'layout_dimension',
      text: d.text,
      inches: d.inches,
      measures:
        'wall' in d.measures
          ? { wall: wall.get(d.measures.wall) ?? d.measures.wall }
          : {
              from: corner.get(d.measures.from) ?? d.measures.from,
              to: corner.get(d.measures.to) ?? d.measures.to,
            },
    }),
  );
  return items;
}

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const str = (s: unknown): s is string => typeof s === 'string';
const isKind = (k: unknown): k is SketchOpeningKind =>
  (SKETCH_OPENING_KINDS as readonly unknown[]).includes(k);

/** A stored session item read back; null when it is not a layout item. */
export function parseLayoutItem(raw: unknown): LayoutItem | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (!str(r.id)) return null;
  if (r.type === 'layout_corner' && finite(r.x) && finite(r.y))
    return { id: r.id, type: 'layout_corner', x: r.x, y: r.y };
  if (r.type === 'layout_wall' && finite(r.number) && str(r.from) && str(r.to))
    return { id: r.id, type: 'layout_wall', number: r.number, from: r.from, to: r.to };
  if (r.type === 'layout_opening' && finite(r.number) && isKind(r.kind) && str(r.wall) && finite(r.at))
    return {
      id: r.id,
      type: 'layout_opening',
      number: r.number,
      kind: r.kind,
      wall: r.wall,
      at: r.at,
      widthText: str(r.widthText) ? r.widthText : null,
      widthIn: finite(r.widthIn) ? r.widthIn : null,
    };
  if (r.type === 'layout_dimension' && str(r.text) && typeof r.measures === 'object' && r.measures) {
    const m = r.measures as Record<string, unknown>;
    const measures: SketchMeasures | null = str(m.wall)
      ? { wall: m.wall }
      : str(m.from) && str(m.to)
        ? { from: m.from, to: m.to }
        : null;
    if (!measures) return null;
    return {
      id: r.id,
      type: 'layout_dimension',
      text: r.text,
      inches: finite(r.inches) ? r.inches : null,
      measures,
    };
  }
  return null;
}

/** A saved fix read back, checked against the item; null when it does not fit. */
export function parseLayoutFix(item: LayoutItem, raw: unknown): LayoutFix | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (item.type === 'layout_wall' && finite(r.lengthIn) && r.lengthIn > 0 && str(r.text))
    return { lengthIn: r.lengthIn, text: r.text };
  if (item.type === 'layout_opening' && isKind(r.kind)) return { kind: r.kind };
  if (item.type === 'layout_wall' && r.use === 'measured') return { use: 'measured' };
  return null;
}

export type TypedLength = { ok: true; fix: LayoutWallFix } | { ok: false; messageKey: 'office.length.refused' };

/** A wall length typed in the review, read with the shared feet-and-inches reader (wall lengths). */
export function readTypedLength(text: string): TypedLength {
  const read = parseLength(text, 'wall_room');
  if (!read.ok) return { ok: false, messageKey: read.messageKey };
  return { ok: true, fix: { lengthIn: read.inches, text: text.trim().slice(0, SKETCH_TEXT_MAX) } };
}

const isWallFix = (f: LayoutFix | null | undefined): f is LayoutWallFix =>
  f !== null && f !== undefined && 'lengthIn' in f;
const isOpeningFix = (f: LayoutFix | null | undefined): f is LayoutOpeningFix =>
  f !== null && f !== undefined && 'kind' in f;
const isMeasuredFix = (f: LayoutFix | null | undefined): f is LayoutMeasuredFix =>
  f !== null && f !== undefined && 'use' in f && f.use === 'measured';

/** The solver's input after the corrections. */
export function layoutSolveInput(
  items: readonly LayoutItem[],
  corrections: LayoutCorrections,
  scale: LayoutScale | null = null,
): SketchSolveInput {
  const gone = (id: string) => corrections[id]?.deleted === true;
  const walls = items.filter((i): i is LayoutWallItem => i.type === 'layout_wall' && !gone(i.id));
  const wallIds = new Set(walls.map((w) => w.id));
  const typed = new Map<string, LayoutWallFix>();
  for (const w of walls) {
    const fix = corrections[w.id]?.fix;
    if (isWallFix(fix)) typed.set(w.id, fix);
  }
  // The wall a dimension measures: named, or the one wall joining its two corners (deleted walls included, so a
  // span of a deleted wall goes with it).
  const allWalls = items.filter((i): i is LayoutWallItem => i.type === 'layout_wall');
  const measured = (m: SketchMeasures): string | null => {
    if ('wall' in m) return m.wall;
    const w = allWalls.find((x) => (x.from === m.from && x.to === m.to) || (x.from === m.to && x.to === m.from));
    return w ? w.id : null;
  };
  const dimensions: SketchSolveDimension[] = [];
  for (const i of items) {
    if (i.type !== 'layout_dimension') continue;
    const w = measured(i.measures);
    if (w !== null && (!wallIds.has(w) || typed.has(w))) continue;
    dimensions.push({ text: i.text, inches: i.inches, measures: i.measures });
  }
  for (const [wall, fix] of typed) dimensions.push({ text: fix.text, inches: fix.lengthIn, measures: { wall } });
  const solveScale: SketchSolveScale | null = scale
    ? {
        inchesPerPixel: scale.inchesPerPixel,
        toleranceIn: scale.toleranceIn,
        useMeasured: walls.filter((w) => isMeasuredFix(corrections[w.id]?.fix)).map((w) => w.id),
      }
    : null;
  return {
    ...(solveScale ? { scale: solveScale } : {}),
    corners: items.flatMap((i) => (i.type === 'layout_corner' ? [{ id: i.id, x: i.x, y: i.y }] : [])),
    walls: walls.map((w) => ({ id: w.id, from: w.from, to: w.to })),
    openings: items.flatMap((i) => {
      if (i.type !== 'layout_opening' || gone(i.id) || !wallIds.has(i.wall)) return [];
      const fix = corrections[i.id]?.fix;
      return [
        {
          kind: isOpeningFix(fix) ? fix.kind : i.kind,
          wall: i.wall,
          at: i.at,
          widthText: i.widthText,
          widthIn: i.widthIn,
        },
      ];
    }),
    dimensions,
  };
}

export type LayoutScaleMismatch = Extract<SketchUnresolved, { kind: 'scale_mismatch' }>;

export type LayoutReviewResult = {
  solved: SolvedSketchLayout;
  /** Missing dimensions and conflicts: Confirm waits until there are none. */
  unresolved: Exclude<SketchUnresolved, { kind: 'unplaced_dimension' } | { kind: 'scale_mismatch' }>[];
  /** Written dimensions not placed on one wall (overall spans): shown, not blocking. */
  unplaced: string[];
  /** EZD-3154: written lengths that differ from the scale, with the one used: shown for review, not blocking. */
  mismatches: LayoutScaleMismatch[];
};

/** The layout solved again after the corrections, with what is left to resolve. */
export function solveLayoutReview(
  items: readonly LayoutItem[],
  corrections: LayoutCorrections,
  scale: LayoutScale | null = null,
): LayoutReviewResult {
  const solved = solveSketchLayout(layoutSolveInput(items, corrections, scale));
  const unresolved: LayoutReviewResult['unresolved'] = [];
  const unplaced: string[] = [];
  const mismatches: LayoutScaleMismatch[] = [];
  for (const u of solved.unresolved) {
    if (u.kind === 'unplaced_dimension') unplaced.push(u.dimension);
    else if (u.kind === 'scale_mismatch') {
      // A length the user typed is their correction, not a reading to check against the scale.
      if (!isWallFix(corrections[u.wall]?.fix)) mismatches.push(u);
    } else unresolved.push(u);
  }
  return { solved, unresolved, unplaced, mismatches };
}

/** Confirm is enabled only when nothing is unresolved (ticket EZD-3152). */
export const layoutConfirmBlocked = (r: LayoutReviewResult): boolean =>
  r.unresolved.length > 0 || r.solved.walls.length === 0;
