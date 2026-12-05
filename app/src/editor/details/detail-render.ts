// EZD-803 (vault/build/assumptions/EZD-801.md Settled "How the detail canvas draws": "The canvas is a scene in the
// editor's one shared WebGL renderer (EZD-207a), drawn from an EZD-238 drawing list built from the detail ... No
// second WebGL context"; Open row "The first ticket that draws detail geometry builds it"): the detail canvas's
// drawing. The plan's render root and scene (plan/render-root.ts, plan/scene.ts) draw the detail's EZD-238 drawing
// items (geometry detailShapeItems) through the plan's batches, so screen and print draw the same lines; the
// selection and the shape being drawn use the scene's selection and highlight lines. Loaded with import() when a
// detail is shown, so three never joins the detail page's first download (CLAUDE.md rule 11).
// EZD-805 (Settled "Text and dimension sizes": model size = paper × 12 ÷ scale): the annotations (text, keynotes,
// leaders, dimensions, breaks) draw over the shapes, their text through the plan's glyph atlas (made here, so it too
// stays out of the first download) at its paper size for the detail's scale.
// EZD-812 (Settled "Underlay file and scale": "The underlay never prints or exports"): the underlay image lies under
// everything as the plan's PDF underlay does (the scene's underlay quad); it is never a drawing item, so the drawing
// list that prints never holds it.
// EZD-813 (Settled "The 3D viewer"): while it lives, the renderer offers its root's offscreen draw to the 3D viewer
// card (detail-offscreen.ts), so the card's pieces draw through this one WebGL context.
import {
  DETAIL_DIMENSION_ROUNDING_IN,
  DETAIL_SCALE_IN_PER_FT,
  detailAnnotationItems,
  detailHatchItems,
  detailPaperPerModelIn,
  detailModelLayers,
  detailReferenceItems,
  detailShapeItems,
  shapeSegments,
  type DetailData,
  type DetailShape,
  type DrawingItem,
  type DrawingList,
  type Point,
} from '@ezdraft/geometry';
import { buildPlanBatches, planAnnotation } from '../plan/batches';
import { layoutText } from '../plan/glyph-atlas';
import { createGlyphAtlas } from '../plan/glyph-atlas-canvas';
import { createPlanRoot } from '../plan/render-root';
import { createPlanScene, type PlanUnderlay } from '../plan/scene';
import { detailOffscreen, setDetailOffscreen, type OffscreenDraw } from './detail-offscreen';
import { cameraFrame, gridStepIn, regionToModel, type PlanView, type Size } from '../plan/view';

/**
 * EZD-804: what the canvas draws: the hatches on shown layers (patterns at paper size for the detail's scale, as they
 * print), then the shapes over them.
 */
export function detailCanvasItems(
  d: DetailData,
  shownLayers: ReadonlySet<string>,
  rounding = DETAIL_DIMENSION_ROUNDING_IN,
): DrawingItem[] {
  const scale = DETAIL_SCALE_IN_PER_FT[d.scale];
  const paper = detailPaperPerModelIn(scale);
  // EZD-912: the architect reference copy first, under everything, light gray.
  return [
    ...detailReferenceItems(d, shownLayers, planAnnotation(scale).modelInPerPt),
    ...detailHatchItems(d, shownLayers, paper),
    ...detailShapeItems(d.shapes, detailModelLayers(d, shownLayers)),
    ...detailAnnotationItems(d, shownLayers, planAnnotation(scale), rounding),
  ];
}

export type DetailRenderer = {
  /** `rounding`: the Defaults row detail_dimension_rounding, in inches. */
  draw(detail: DetailData, shownLayers: ReadonlySet<string>, rounding?: number): void;
  select(shapes: readonly DetailShape[]): void;
  preview(shape: DetailShape | null): void;
  /** EZD-805: an annotation tool's rubber band, as a path through the points (none: cleared). */
  previewPath(points: readonly Point[]): void;
  setView(view: PlanView, size: Size): void;
  /** EZD-812: the underlay image and its corners in detail inches; null removes it. */
  setUnderlay(u: PlanUnderlay | null): void;
  dispose(): void;
};

const segmentsOf = (shapes: readonly DetailShape[]): Float32Array => {
  const values: number[] = [];
  for (const s of shapes)
    for (const [a, b] of shapeSegments(s)) values.push(a.x, a.y, 0, b.x, b.y, 0);
  return Float32Array.from(values);
};
const NONE = new Float32Array(0);

export async function createDetailRenderer(
  canvas: HTMLCanvasElement,
  size: Size,
): Promise<DetailRenderer> {
  const scene = createPlanScene();
  const root = createPlanRoot(canvas, scene);
  await root.start(size);
  let current = size;
  let list: DrawingList | null = null;
  let atlas = false;
  const drawText = () => {
    if (!atlas) return;
    scene.setText(layoutText(list));
    root.invalidate();
  };
  let disposed = false;
  const offscreen: OffscreenDraw | null =
    root.renderOffscreen === undefined
      ? null
      : (object, camera, width, height) => root.renderOffscreen!(object, camera, width, height);
  setDetailOffscreen(offscreen);
  // No atlas (a font missing): the lines still draw, without their text.
  createGlyphAtlas().then(
    (canvas) => {
      if (disposed) return;
      scene.setAtlas(canvas);
      atlas = true;
      drawText();
    },
    () => undefined,
  );
  return {
    draw(detail, shownLayers, rounding) {
      list = { level: '', items: detailCanvasItems(detail, shownLayers, rounding), omitted: [] };
      scene.setBatches(buildPlanBatches(list));
      root.invalidate();
      drawText();
    },
    select(shapes) {
      scene.setSelection({ fill: NONE, body: NONE, segments: segmentsOf(shapes) });
      root.invalidate();
    },
    preview(shape) {
      scene.setHighlight(NONE, shape === null ? NONE : segmentsOf([shape]));
      root.invalidate();
    },
    previewPath(points) {
      const values: number[] = [];
      for (let i = 0; i + 1 < points.length; i++)
        values.push(points[i]!.x, points[i]!.y, 0, points[i + 1]!.x, points[i + 1]!.y, 0);
      scene.setHighlight(NONE, values.length === 0 ? NONE : Float32Array.from(values));
      root.invalidate();
    },
    setView(view, next) {
      if (next.width !== current.width || next.height !== current.height) {
        current = next;
        root.resize(next);
      }
      root.setCamera(cameraFrame(view, next, { x: 0, y: 0 }));
      const origin = regionToModel(view, { x: 0, y: 0 });
      scene.setGrid({
        originX: origin.x,
        originY: origin.y,
        ppi: view.ppi,
        stepIn: gridStepIn(view.ppi),
      });
      root.invalidate();
    },
    setUnderlay(u) {
      scene.setUnderlay(u);
      root.invalidate();
    },
    dispose() {
      disposed = true;
      if (offscreen !== null && detailOffscreen() === offscreen) setDetailOffscreen(null);
      root.unmount();
      scene.dispose();
    },
  };
}
