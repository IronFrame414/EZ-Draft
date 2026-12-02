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
  mirrorShape,
  moveShape,
  pointToGrain,
  shapesAt,
  type DetailData,
  type DetailShape,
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

export function mirrorShapes(d: DetailData, ids: readonly string[]): DetailData | null {
  const selected = pick(d, ids);
  const box = boxOfShapes(selected);
  if (box === null) return null;
  const axis = (box.minX + box.maxX) / 2;
  return replaceShapes(
    d,
    selected.map((s) => mirrorShape(s, axis)),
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
  return replaceShapes(
    d,
    selected.map((s) => {
      const b = boxOfShapes([s])!;
      if (edge === 'left') return moveShape(s, all.minX - b.minX, 0);
      if (edge === 'right') return moveShape(s, all.maxX - b.maxX, 0);
      if (edge === 'top') return moveShape(s, 0, all.maxY - b.maxY);
      return moveShape(s, 0, all.minY - b.minY);
    }),
  );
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
    hatches: d.hatches.filter((h) => !gone.has(h.shapeId)),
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
