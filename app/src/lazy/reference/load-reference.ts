// EZD-901b (11 rules 3, 5; AC-EZD-901b-1; vault/build/assumptions/EZD-901b.md Settled "Loading and the worker",
// "Where the reference draws"): loads one reference into the plan. The visible layers' files go to the worker pool
// (download or device cache, decode, drawable arrays, handed over); the page adds at most one finished layer per
// animation frame, so no main-thread task grows with the drawing, and the status bar counts "Loading layers n of m".
// Hidden layers are not loaded (EZD-904 loads them when shown).
// EZD-905 (S11 "Paper-space layout selector"; vault/build/assumptions/EZD-905.md Settled "As drawn layouts and
// viewports"): the files are of one space; a layout's layer may have its own sheet file and a view file (model
// space through the layout's viewports), both drawn in the layer's colour and counted as one layer.
import type { ReferenceLayerDraw } from '../../editor/plan/scene';
import { tokenRgb, parseCssColor } from '../../editor/plan/color';
import type { ReferenceStatusStore } from '../../editor/plan/ReferenceDrawing';
import type { ReferenceLayerGeometry } from '../../lib/reference/layer-geometry';
import { REFERENCE_LAYER_JOB, type ReferenceLayerInput } from '../../lib/reference/layer-job';

/** What the files route answers (server/references/reference-read.ts ReferenceFiles). */
export type ReferenceFilesBody = {
  id: string;
  units: { name: string; inchesPerUnit: number };
  // EZD-905: the space these files draw (0 when absent) and the selector's choices (Model, then each layout).
  space?: number;
  spaces?: Array<{ space: number; name: string; count: number }>;
  origin: { x: number; y: number };
  layers: Array<{
    name: string;
    color: string;
    visible: boolean;
    count: number;
    file: string | null;
    url: string | null;
    viewFile?: string | null;
    viewUrl?: string | null;
  }>;
};

export type ReferencePlan = {
  setReference(origin: { x: number; y: number } | null): void;
  addReferenceLayer(layer: ReferenceLayerDraw): void;
};

export type RunLayer = (input: ReferenceLayerInput) => Promise<ReferenceLayerGeometry>;

/**
 * The layer's file colour as drawn: AutoCAD colour 7 (stored as white) draws in ink on a light background, as
 * AutoCAD itself swaps it; any other colour is the file's (Q-0784). Readable shades for other light colours are EZD-904's.
 */
export function layerColor(hex: string): { r: number; g: number; b: number } {
  const c = parseCssColor(hex);
  if (c === null || (c.r === 1 && c.g === 1 && c.b === 1)) return tokenRgb('--ez-ink');
  return c;
}

/** The files of one layer that draw this space: its own, then its view through the layout's viewports. */
function partsOf(l: ReferenceFilesBody['layers'][number]): Array<{ file: string; url: string }> {
  const out: Array<{ file: string; url: string }> = [];
  if (l.file && l.url) out.push({ file: l.file, url: l.url });
  if (l.viewFile && l.viewUrl) out.push({ file: l.viewFile, url: l.viewUrl });
  return out;
}

/** The layers that load now: visible in the file and with a file in this space. */
export function layersToLoad(files: ReferenceFilesBody): ReferenceFilesBody['layers'] {
  return files.layers.filter((l) => l.visible && partsOf(l).length > 0);
}

export async function loadReference(o: {
  files: ReferenceFilesBody;
  plan: ReferencePlan;
  status: ReferenceStatusStore;
  run: RunLayer;
  keyOf: (file: string) => string;
  // One call per finished layer, on the next animation frame.
  nextFrame?: () => Promise<void>;
  live?: () => boolean;
}): Promise<number> {
  const { files, plan, status, run } = o;
  const live = o.live ?? (() => true);
  const nextFrame =
    o.nextFrame ?? (() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  const layers = layersToLoad(files);
  const m = layers.length;
  plan.setReference(files.origin);
  status.set({ units: files.units.name, loading: m > 0 ? { n: 0, m } : null });
  const space = files.space ?? 0;
  const jobs = layers.map((l) =>
    Promise.all(
      partsOf(l).map((p) =>
        run(space === 0 ? { url: p.url, key: o.keyOf(p.file) } : { url: p.url, key: o.keyOf(p.file), space }),
      ),
    ),
  );
  // A failure is met in order below; the later jobs' failures are not left unhandled.
  for (const j of jobs) j.catch(() => {});
  // Added in the file's layer order, each on its own frame, as soon as its job has finished.
  let n = 0;
  for (let i = 0; i < layers.length; i++) {
    const parts = await jobs[i]!;
    await nextFrame();
    if (!live()) return n;
    const l = layers[i]!;
    for (const g of parts) {
      plan.addReferenceLayer({
        name: l.name,
        color: layerColor(l.color),
        lines: g.lines,
        hatchFrom: g.hatchFrom,
        fills: g.fills,
        textPositions: g.textPositions,
        textUvs: g.textUvs,
        bounds: g.bounds,
        ...(g.snap === undefined ? {} : { snap: g.snap }),
      });
    }
    n += 1;
    status.set({ units: files.units.name, loading: n < m ? { n, m } : null });
  }
  return n;
}

export { REFERENCE_LAYER_JOB };
