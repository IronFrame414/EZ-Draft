// EZD-803 (S10 Controls "Mirror, copy, align (not in mockup) | Canvas / context menu | Same as plan editor"; Canvas
// click "Selects the smallest object; repeat clicks cycle outward (plan editor rule)"; Keyboard "Esc, Delete,
// Undo/redo"; vault/build/assumptions/EZD-803.md Settled "Mirror, copy, align, select, undo"): the detail's edits on
// selected shapes, as the plan editor's (edit/arrange-changes.ts, edit/edit-changes.ts) do them:
// - Mirror flips the selection left to right about the vertical line through the middle of its box.
// - Align moves each selected shape so its edge lines up with the same edge of the whole selection (2 or more).
// - Copy keeps the shapes; Paste places new copies with their box centred on the point.
// - Delete removes the shapes and what hangs on them (a hatch or extrusion of the shape; a part's or leader's link).
// Each is one new DetailData, saved as one store edit, so one undo step (Q-0630). Pure; no React.
import {
  boxOfShapes,
  closedShapePolygon,
  regionAt,
  withHatch,
  mirrorShapesWith,
  moveShape,
  withShapesMoved,
  pointToGrain,
  shapesAt,
  type DetailData,
  type DetailHatch,
  type DetailShape,
  type LineRole,
  type Point,
} from '@ezdraft/geometry';

export const ALIGN_EDGES = ['left', 'right', 'top', 'bottom'] as const;
export type AlignEdge = (typeof ALIGN_EDGES)[number];

const pick = (d: DetailData, ids: readonly string[]) => {
  const set = new Set(ids);
  return d.shapes.filter((s) => set.has(s.id));
};

const replaceShapes = (d: DetailData, changed: readonly DetailShape[]): DetailData => {
  const byId = new Map(changed.map((s) => [s.id, s]));
  return { ...d, shapes: d.shapes.map((s) => byId.get(s.id) ?? s) };
};

/** A new shape added to the detail. */
export const withShape = (d: DetailData, shape: DetailShape): DetailData => ({
  ...d,
  shapes: [...d.shapes, shape],
});

// EZD-805 (S10 Leader "it follows the object when moved"): Mirror and Align carry the leaders attached to the shapes.
export function mirrorShapes(d: DetailData, ids: readonly string[]): DetailData | null {
  const selected = pick(d, ids);
  const box = boxOfShapes(selected);
  if (box === null) return null;
  const axis = (box.minX + box.maxX) / 2;
  return mirrorShapesWith(
    d,
    selected.map((s) => s.id),
    axis,
  );
}

export function alignShapes(
  d: DetailData,
  ids: readonly string[],
  edge: AlignEdge,
): DetailData | null {
  const selected = pick(d, ids);
  if (selected.length < 2) return null;
  const all = boxOfShapes(selected)!;
  const moved = new Map<string, { shape: DetailShape; map: (p: Point) => Point }>();
  for (const s of selected) {
    const b = boxOfShapes([s])!;
    const [dx, dy] =
      edge === 'left'
        ? [all.minX - b.minX, 0]
        : edge === 'right'
          ? [all.maxX - b.maxX, 0]
          : edge === 'top'
            ? [0, all.maxY - b.maxY]
            : [0, all.minY - b.minY];
    moved.set(s.id, {
      shape: moveShape(s, dx, dy),
      map: (p) => pointToGrain({ x: p.x + dx, y: p.y + dy }),
    });
  }
  return withShapesMoved(d, moved);
}

export const copyShapes = (d: DetailData, ids: readonly string[]): DetailShape[] => pick(d, ids);

/** The copied shapes placed again with new ids, their box centred on `at`; null when nothing is copied. */
export function pasteShapes(
  d: DetailData,
  clip: readonly DetailShape[],
  at: Point,
  newId: () => string,
): { data: DetailData; ids: string[] } | null {
  const box = boxOfShapes(clip);
  if (box === null) return null;
  const target = pointToGrain(at);
  const dx = target.x - (box.minX + box.maxX) / 2;
  const dy = target.y - (box.minY + box.maxY) / 2;
  const layers = new Set(d.layers.map((l) => l.id));
  const fallback = d.layers[0]?.id;
  if (fallback === undefined) return null;
  const pasted = clip.map((s) => ({
    ...moveShape(s, dx, dy),
    id: newId(),
    // A shape copied from a layer this detail does not have lands on its first layer.
    layer: layers.has(s.layer) ? s.layer : fallback,
  }));
  return { data: { ...d, shapes: [...d.shapes, ...pasted] }, ids: pasted.map((s) => s.id) };
}

export function deleteShapes(d: DetailData, ids: readonly string[]): DetailData | null {
  const gone = new Set(pick(d, ids).map((s) => s.id));
  if (gone.size === 0) return null;
  return {
    ...d,
    shapes: d.shapes.filter((s) => !gone.has(s.id)),
    // EZD-804: a hatch on a loop goes with any of the loop's shapes.
    hatches: d.hatches.filter(
      (h) => !gone.has(h.shapeId) && !(h.edges ?? []).some((e) => gone.has(e)),
    ),
    extrusions: d.extrusions.filter((e) => !gone.has(e.profileShapeId)),
    parts: d.parts.map((p) =>
      p.shapeIds.some((s) => gone.has(s))
        ? { ...p, shapeIds: p.shapeIds.filter((s) => !gone.has(s)) }
        : p,
    ),
    leaders: d.leaders.map((l) =>
      l.attachedTo !== null && gone.has(l.attachedTo) ? { ...l, attachedTo: null } : l,
    ),
  };
}

/** The layers a shape may be drawn on or picked from: shown and not locked. */
export const openLayers = (d: DetailData): Set<string> =>
  new Set(d.layers.filter((l) => l.visible && !l.locked).map((l) => l.id));

/** The layer new shapes go on: the first shown, unlocked layer; null when there is none. */
export const drawLayer = (d: DetailData): string | null =>
  d.layers.find((l) => l.visible && !l.locked)?.id ?? null;

/**
 * The plan's click rule: the smallest shape under the point; a repeat click on the same spot (the current selection
 * is one of the shapes there) moves to the next larger one, back to the smallest after the largest.
 */
export function clickPick(
  d: DetailData,
  at: Point,
  tolerance: number,
  selected: readonly string[],
): string | null {
  const open = openLayers(d);
  const under = shapesAt(
    d.shapes.filter((s) => open.has(s.layer)),
    at,
    tolerance,
  );
  if (under.length === 0) return null;
  if (selected.length !== 1) return under[0]!;
  const i = under.indexOf(selected[0]!);
  return i === -1 ? under[0]! : under[(i + 1) % under.length]!;
}

/**
 * The plan's Shift+click rule (selection-controller.ts): the smallest shape under the point joins the selection, or
 * leaves it when already selected; a Shift+click on empty space keeps the selection as it is.
 */
export function shiftPick(
  d: DetailData,
  at: Point,
  tolerance: number,
  selected: readonly string[],
): string[] {
  const hit = clickPick(d, at, tolerance, []);
  if (hit === null) return [...selected];
  return selected.includes(hit) ? selected.filter((id) => id !== hit) : [...selected, hit];
}

// ---- EZD-804 line roles and hatches ----

/** EZD-804: the hatch picked in the left panel: a standard pattern, or `custom` with its company library hatch. */
export type HatchPick = { pattern: DetailHatch; libraryHatchId: string | null };

/**
 * S10 Line role row "Sets role of selected or next lines": the selected shapes take `role`, as one edit; null when
 * nothing selected changes.
 */
export function withRole(d: DetailData, ids: readonly string[], role: LineRole): DetailData | null {
  const changed = pick(d, ids).filter((s) => s.role !== role);
  if (changed.length === 0) return null;
  return replaceShapes(
    d,
    changed.map((s) => ({ ...s, role })),
  );
}

/**
 * S10 Hatch swatch "Applies hatch to the selected closed region": each selected closed shape (rectangle, circle,
 * closed polyline) takes the hatch, on the shape's own layer, as one edit; null when none of the selection is closed.
 */
export function hatchShapes(
  d: DetailData,
  ids: readonly string[],
  hatch: HatchPick,
  newId: () => string,
): DetailData | null {
  const closed = pick(d, ids).filter((s) => closedShapePolygon(s) !== null);
  if (closed.length === 0) return null;
  return closed.reduce(
    (acc, s) =>
      withHatch(acc, { shapeId: s.id, edges: null }, hatch, { id: newId(), layer: s.layer }),
    d,
  );
}

/**
 * S10 Tool: Hatch "Click a closed region to fill with the active hatch": the smallest closed region of the shown,
 * unlocked shapes holding the point takes the hatch, on the layer of the shape it is anchored to; null when the point is in
 * no closed region.
 */
export function hatchAt(
  d: DetailData,
  at: Point,
  hatch: HatchPick,
  newId: () => string,
): DetailData | null {
  const open = openLayers(d);
  const shapes = d.shapes.filter((s) => open.has(s.layer));
  const region = regionAt(shapes, at);
  if (region === null) return null;
  const layer = shapes.find((s) => s.id === region.shapeId)!.layer;
  return withHatch(d, region, hatch, { id: newId(), layer });
}
