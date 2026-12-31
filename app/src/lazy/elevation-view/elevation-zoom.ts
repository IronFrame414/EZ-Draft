// EZD-3056 (2.5D build spec "UI requirements > Behavior": "Touch: tap to select, drag to move, pinch to zoom"; ticket
// record: "a two-finger pinch zooms the elevation about the pinch centre and a one-finger drag on empty wall pans",
// "Zoom has buttons as on the Plan"; AC-EZD-3056-1): the Elevation drawing's zoom and pan, as the box of the drawing
// the SVG shows (its viewBox, in the SVG's own units, y down). Every pick, place and drag reads the pointer through the
// drawing's screen matrix, so they stay right at any zoom. The fitted box (the whole face) is zoom 1.
// - zoomAbout scales the box about a point, which keeps its place on screen: the box keeps its shape, so the SVG's
//   "meet" fit keeps the same margins and the point's fraction of the box is its fraction of the screen.
// - The zoom buttons step by the Plan's factor, 1.25 (editor/plan/controller.ts ZOOM_STEP_FACTOR), about the box's
//   centre; Fit goes back to the fitted box. The zoom is held between 1/2 and 16 times the fit
//   (vault/build/assumptions/EZD-3056.md).
// - A pinch is the box at its start scaled by the fingers' distance over their start distance about the point that
//   was under their start centre, then moved so that point is under their centre now.

/** The box the drawing shows, in SVG units (x right, y down). */
export type ViewBox = { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
export type XY = { readonly x: number; readonly y: number };

/** The zoom buttons' step: the Plan's (editor/plan/controller.ts ZOOM_STEP_FACTOR). */
export const ZOOM_STEP = 1.25;
/** The least and most zoom, times the fitted box. */
export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 16;

/** The zoom of `box` against the fitted box `fit` (1 when it shows the whole face). */
export const zoomOf = (fit: ViewBox, box: ViewBox): number => fit.w / box.w;

/** `box` zoomed by `factor` about `at` (SVG units), the zoom held between MIN_ZOOM and MAX_ZOOM of `fit`. */
export function zoomAbout(fit: ViewBox, box: ViewBox, factor: number, at: XY): ViewBox {
  const k = zoomOf(fit, box);
  const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k * factor));
  const f = next / k;
  return {
    x: at.x - (at.x - box.x) / f,
    y: at.y - (at.y - box.y) / f,
    w: box.w / f,
    h: box.h / f,
  };
}

/** `box` zoomed by `factor` about its centre (the zoom buttons). */
export const zoomCentre = (fit: ViewBox, box: ViewBox, factor: number): ViewBox =>
  zoomAbout(fit, box, factor, { x: box.x + box.w / 2, y: box.y + box.h / 2 });

/** The box moved so the drawing moves `dx`, `dy` SVG units on screen (a pan: the box moves the other way). */
export const panBy = (box: ViewBox, dx: number, dy: number): ViewBox => ({
  ...box,
  x: box.x - dx,
  y: box.y - dy,
});

/** A pinch's start: the box then, the fingers' distance and centre on screen, and the SVG point under that centre. */
export type PinchStart = {
  readonly box: ViewBox;
  readonly distance: number;
  readonly centre: XY;
  readonly at: XY;
  /** Screen pixels per SVG unit at the start. */
  readonly scale: number;
};

/** The box for a pinch now at `distance` and `centre` (screen) from `start`. */
export function pinchBox(fit: ViewBox, start: PinchStart, distance: number, centre: XY): ViewBox {
  if (start.distance <= 0 || distance <= 0) return start.box;
  const zoomed = zoomAbout(fit, start.box, distance / start.distance, start.at);
  const scale = start.scale * (start.box.w / zoomed.w);
  return panBy(zoomed, (centre.x - start.centre.x) / scale, (centre.y - start.centre.y) / scale);
}

/** The viewBox attribute of `box`. */
export const viewBoxOf = (box: ViewBox): string => `${box.x} ${box.y} ${box.w} ${box.h}`;
