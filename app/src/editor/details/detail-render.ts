// EZD-803 (vault/build/assumptions/EZD-801.md Settled "How the detail canvas draws": "The canvas is a scene in the
// editor's one shared WebGL renderer (EZD-207a), drawn from an EZD-238 drawing list built from the detail ... No
// second WebGL context"; Open row "The first ticket that draws detail geometry builds it"): the detail canvas's
// drawing. The plan's render root and scene (plan/render-root.ts, plan/scene.ts) draw the detail's EZD-238 drawing
// items (geometry detailShapeItems) through the plan's batches, so screen and print draw the same lines; the
// selection and the shape being drawn use the scene's selection and highlight lines. Loaded with import() when a
// detail is shown, so three never joins the detail page's first download (CLAUDE.md rule 11).
import { detailShapeItems, shapeSegments, type DetailShape } from '@ezdraft/geometry';
import { buildPlanBatches } from '../plan/batches';
import { createPlanRoot } from '../plan/render-root';
import { createPlanScene } from '../plan/scene';
import { cameraFrame, gridStepIn, regionToModel, type PlanView, type Size } from '../plan/view';

export type DetailRenderer = {
  draw(shapes: readonly DetailShape[], shownLayers: ReadonlySet<string>): void;
  select(shapes: readonly DetailShape[]): void;
  preview(shape: DetailShape | null): void;
  setView(view: PlanView, size: Size): void;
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
  return {
    draw(shapes, shownLayers) {
      scene.setBatches(
        buildPlanBatches({ level: '', items: detailShapeItems(shapes, shownLayers), omitted: [] }),
      );
      root.invalidate();
    },
    select(shapes) {
      scene.setSelection({ fill: NONE, body: NONE, segments: segmentsOf(shapes) });
      root.invalidate();
    },
    preview(shape) {
      scene.setHighlight(NONE, shape === null ? NONE : segmentsOf([shape]));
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
    dispose() {
      root.unmount();
      scene.dispose();
    },
  };
}
