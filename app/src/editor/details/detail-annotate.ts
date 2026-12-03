// EZD-805 (S10 Controls Tool: Text "Free text. Fixed print sizes", Tool: Keynote "Places a numbered keynote bubble with
// leader; adds a row to Keynotes", Tool: Leader "Draws a leader attached to an object; it follows the object when
// moved. Free arrows also allowed. Label text typed, filled from the part, or a keynote number", Tool: Dimension
// "Linear and angular dims, thickness and spacing, typed override", Tool: Break; Keyboard Esc "Cancel tool";
// vault/build/assumptions/EZD-805.md Settled rows): the five annotation tools as one pure reducer.
// - Text: a click opens a text box there; its text is placed at the picked size (3/32" notes by default).
// - Leader: a click on an object (or empty space, a free arrow) sets the arrow end, a second click the label end. On a
//   part's shape the label is the part's name; a label end on a keynote bubble reads that keynote's number; otherwise a
//   box takes the typed label.
// - Keynote: the arrow end, then the bubble; the keynote takes the next number and a Keynotes row.
// - Dimension: Linear (two points, then the line's place), Angular (vertex, then a point on each leg), Spacing (two like
//   shapes, then the line's place), Thickness (one click on a closed shape).
// - Break: two clicks.
// Pure; no React.
import {
  DETAIL_LABEL_SIZE,
  DETAIL_SCALE_IN_PER_FT,
  KEYNOTE_BUBBLE_EM,
  PAPER_SIZE_IN,
  dimensionOffsetThrough,
  pointToGrain,
  spacingPoints,
  thicknessPoints,
  withBreak,
  withDimension,
  withLeader,
  withPlacedKeynote,
  withText,
  type DetailData,
  type DetailDimension,
  type DetailKeynote,
  type PaperSize,
  type Point,
} from '@ezdraft/geometry';

export const ANNOTATION_TOOLS = ['text', 'keynote', 'leader', 'dimension', 'break'] as const;
export type AnnotationTool = (typeof ANNOTATION_TOOLS)[number];
export const isAnnotationTool = (id: string | null): id is AnnotationTool =>
  id !== null && (ANNOTATION_TOOLS as readonly string[]).includes(id);

/** Settled "Dimension kinds": the Dimension tool's kinds, Linear first. */
export const DIMENSION_KINDS = ['linear', 'angular', 'spacing', 'thickness'] as const;
export type DimensionKind = (typeof DIMENSION_KINDS)[number];

/** Settled "Text and dimension sizes": the Text tool's sizes, 3/32" (a note) first. */
export const TEXT_SIZES: readonly PaperSize[] = ['3/32', '1/8', '3/16', '1/4'];

export type AnnotationState = {
  readonly tool: AnnotationTool;
  readonly points: readonly Point[];
  /** The shape under each click (null: none). */
  readonly hits: readonly (string | null)[];
  /** Set while a text box is open for this tool's text. */
  readonly box: { at: Point; kind: 'text' | 'leader' } | null;
};
export const startAnnotation = (tool: AnnotationTool): AnnotationState => ({
  tool,
  points: [],
  hits: [],
  box: null,
});

export type AnnotationContext = {
  detail: DetailData;
  newId: () => string;
  layer: string;
  dimensionKind: DimensionKind;
  textSize: PaperSize;
};

export type AnnotationStep = {
  state: AnnotationState;
  data: DetailData | null;
  /** False when the event did nothing (a cancel with nothing started leaves the tool to the caller). */
  handled: boolean;
};

const step = (
  state: AnnotationState,
  data: DetailData | null = null,
  handled = true,
): AnnotationStep => ({
  state,
  data,
  handled,
});

/**
 * Settled "Label: typed, the part's name, or a keynote number": the placed keynote whose bubble holds `p` (a circle
 * KEYNOTE_BUBBLE_EM of the 1/8" label size, in detail inches: paper × 12 ÷ scale); null when none.
 */
export function keynoteAt(d: DetailData, p: Point): DetailKeynote | null {
  const r =
    KEYNOTE_BUBBLE_EM * PAPER_SIZE_IN[DETAIL_LABEL_SIZE] * (12 / DETAIL_SCALE_IN_PER_FT[d.scale]);
  for (const k of d.keynotes)
    if (k.bubble !== null && Math.hypot(p.x - k.bubble.x, p.y - k.bubble.y) <= r) return k;
  return null;
}

const partOf = (d: DetailData, shapeId: string | null): string | null =>
  shapeId === null ? null : (d.parts.find((p) => p.shapeIds.includes(shapeId))?.id ?? null);

const dimension = (
  ctx: AnnotationContext,
  kind: DetailDimension['kind'],
  points: Point[],
  offset: number,
): DetailData =>
  withDimension(ctx.detail, {
    id: ctx.newId(),
    kind,
    points: points.map(pointToGrain),
    offset,
    override: null,
    layer: ctx.layer,
  });

/** A click at `at` (snapped) on shape `hit` (or none). */
export function clickAnnotation(
  state: AnnotationState,
  at: Point,
  hit: string | null,
  ctx: AnnotationContext,
): AnnotationStep {
  if (state.box !== null) return step(state);
  const p = pointToGrain(at);
  const points = [...state.points, p];
  const hits = [...state.hits, hit];
  const fresh = startAnnotation(state.tool);
  const more = () => step({ ...state, points, hits });
  const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
  const last = state.points[state.points.length - 1];
  switch (state.tool) {
    case 'text':
      return step({ ...state, points: [p], hits: [hit], box: { at: p, kind: 'text' } });
    case 'break':
      if (last === undefined) return more();
      if (same(last, p)) return step(state);
      return step(
        fresh,
        withBreak(ctx.detail, { id: ctx.newId(), a: last, b: p, layer: ctx.layer }),
      );
    case 'keynote':
      if (last === undefined) return more();
      if (same(last, p)) return step(state);
      return step(
        fresh,
        withPlacedKeynote(ctx.detail, {
          keynoteId: ctx.newId(),
          leaderId: ctx.newId(),
          target: last,
          attachedTo: state.hits[0] ?? null,
          bubble: p,
          layer: ctx.layer,
        }),
      );
    case 'leader': {
      if (last === undefined) return more();
      if (same(last, p)) return step(state);
      const attachedTo = state.hits[0] ?? null;
      // A label end on a keynote bubble: the leader reads that keynote's number and ends at the bubble.
      const keynote = keynoteAt(ctx.detail, p);
      if (keynote !== null)
        return step(
          fresh,
          withLeader(ctx.detail, {
            id: ctx.newId(),
            points: [last, keynote.bubble!],
            attachedTo,
            text: '',
            partId: null,
            keynoteId: keynote.id,
            layer: ctx.layer,
          }),
        );
      const partId = partOf(ctx.detail, attachedTo);
      if (partId !== null)
        return step(
          fresh,
          withLeader(ctx.detail, {
            id: ctx.newId(),
            points: [last, p],
            attachedTo,
            text: '',
            partId,
            keynoteId: null,
            layer: ctx.layer,
          }),
        );
      return step({ ...state, points, hits, box: { at: p, kind: 'leader' } });
    }
    case 'dimension':
      return clickDimension(state, p, hit, ctx);
  }
}

function clickDimension(
  state: AnnotationState,
  p: Point,
  hit: string | null,
  ctx: AnnotationContext,
): AnnotationStep {
  const fresh = startAnnotation('dimension');
  const shape = (id: string | null) =>
    id === null ? undefined : ctx.detail.shapes.find((s) => s.id === id);
  const pts = state.points;
  const next = () => step({ ...state, points: [...pts, p], hits: [...state.hits, hit] });
  switch (ctx.dimensionKind) {
    case 'thickness': {
      const s = shape(hit);
      const across = s === undefined ? null : thicknessPoints(s, p);
      return across === null ? step(state) : step(fresh, dimension(ctx, 'linear', across, 0));
    }
    case 'spacing': {
      if (pts.length === 0) return shape(hit) === undefined ? step(state) : next();
      if (pts.length === 1) {
        const a = shape(state.hits[0] ?? null);
        const b = shape(hit);
        if (a === undefined || b === undefined || spacingPoints(a, b) === null) return step(state);
        return next();
      }
      const centres = spacingPoints(shape(state.hits[0] ?? null)!, shape(state.hits[1] ?? null)!)!;
      return step(
        fresh,
        dimension(ctx, 'spacing', centres, dimensionOffsetThrough(centres[0], centres[1], p)),
      );
    }
    case 'linear': {
      const last = pts[pts.length - 1];
      if (last !== undefined && last.x === p.x && last.y === p.y) return step(state);
      if (pts.length < 2) return next();
      return step(
        fresh,
        dimension(ctx, 'linear', [pts[0]!, pts[1]!], dimensionOffsetThrough(pts[0]!, pts[1]!, p)),
      );
    }
    case 'angular': {
      const last = pts[pts.length - 1];
      if (last !== undefined && last.x === p.x && last.y === p.y) return step(state);
      if (pts.length < 2) return next();
      if (pts[0]!.x === p.x && pts[0]!.y === p.y) return step(state);
      return step(fresh, dimension(ctx, 'angular', [pts[0]!, pts[1]!, p], 0));
    }
  }
}

/**
 * The open text box committed with `text`: a Text tool note (none for blank text) or a leader with the typed label
 * (blank: a free arrow with no label). The box closes either way.
 */
export function commitAnnotationText(
  state: AnnotationState,
  text: string,
  ctx: AnnotationContext,
): AnnotationStep {
  const box = state.box;
  if (box === null) return step(state, null, false);
  const fresh = startAnnotation(state.tool);
  if (box.kind === 'text') {
    const clean = text.replace(/\r\n?/g, '\n').trim();
    if (clean === '') return step(fresh);
    return step(
      fresh,
      withText(ctx.detail, {
        id: ctx.newId(),
        position: box.at,
        text: clean,
        paperSize: ctx.textSize,
        layer: ctx.layer,
      }),
    );
  }
  const [end, label] = state.points;
  if (end === undefined || label === undefined) return step(fresh);
  return step(
    fresh,
    withLeader(ctx.detail, {
      id: ctx.newId(),
      points: [end, label],
      attachedTo: state.hits[0] ?? null,
      // eslint-disable-next-line no-control-regex
      text: text.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim(),
      partId: null,
      keynoteId: null,
      layer: ctx.layer,
    }),
  );
}

/** Esc: the box or the clicks so far are dropped; with nothing started the caller ends the tool. */
export function cancelAnnotation(state: AnnotationState): AnnotationStep {
  if (state.points.length === 0 && state.box === null) return step(state, null, false);
  return step(startAnnotation(state.tool));
}

/**
 * S10 Dimension "typed override": the dimension whose line (or arc) passes within `tolerance` of `p`, on a shown
 * layer; null when none.
 */
export function dimensionAt(
  d: DetailData,
  p: Point,
  tolerance: number,
  shownLayers: ReadonlySet<string>,
): string | null {
  for (const m of d.dimensions) {
    if (!shownLayers.has(m.layer)) continue;
    if (m.kind === 'angular') {
      const [v, a, b] = m.points;
      if (v === undefined || a === undefined || b === undefined) continue;
      const r =
        m.offset > 0
          ? m.offset
          : Math.min(Math.hypot(a.x - v.x, a.y - v.y), Math.hypot(b.x - v.x, b.y - v.y));
      if (Math.abs(Math.hypot(p.x - v.x, p.y - v.y) - r) <= tolerance) return m.id;
      continue;
    }
    const [a, b] = m.points as [Point, Point];
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    if (l === 0) continue;
    const u = { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
    const n = { x: -u.y, y: u.x };
    const from = { x: a.x + n.x * m.offset, y: a.y + n.y * m.offset };
    const t = Math.max(0, Math.min(l, (p.x - from.x) * u.x + (p.y - from.y) * u.y));
    const q = { x: from.x + u.x * t, y: from.y + u.y * t };
    if (Math.hypot(p.x - q.x, p.y - q.y) <= tolerance) return m.id;
  }
  return null;
}

/** What a dimension's text box starts with: its override, or nothing (the measure shows until text is typed). */
export const overrideOf = (d: DetailData, id: string): string =>
  d.dimensions.find((m) => m.id === id)?.override ?? '';
