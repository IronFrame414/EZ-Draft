// EZD-3095 (spec additions 2026-12-19-model-2-5d-build-spec.md "Export": "A 3D line drawing can be placed on a sheet as
// true vector lines with hidden lines removed"; spec "Storage": sheets are never stored; AC-EZD-3095-2, -3): a '3d'
// viewport's drawing on the Sheets screen. The viewport names a saved 3D view (camera_view); its segments come from the
// hidden-line worker (EZD-3094, workers/hidden-line.worker.ts) for that view's camera and the viewport's floor, and are
// scaled to fit the viewport's column of the drawing area as lines in the dark pen. Nothing here is stored: the screen
// holds the segments in memory and works them out again when the model changes.
//
// The saved views are read from the camera-views route as the 3D screen reads them (lazy/scene-3d/saved-views.ts); that
// module is reached only by import() from outside its folder, so the answer is read here with the fields the drawing
// needs.
// EZD-3096: the pen, the fitting and the drawings moved to lib/sheets/viewport-3d.ts, shared with the PDF job; they are
// exported here as before.
import { createWorkerPool, type WorkerPool } from '../../editor/workers/worker-pool';
import type { SheetSegment } from '../edge-projection';
import type { HiddenLineJobInput } from '../../workers/hidden-line-job';
import type { SavedView } from '../scene-3d/saved-views';

export {
  VIEW3D_INK,
  VIEW3D_PEN_IN,
  VIEW3D_INSET,
  fitSegments,
  floorObjects,
  sheet3dDrawings,
  type SheetLine,
  type View3dItem,
} from '../../lib/sheets/viewport-3d';

/** The hidden-line job's kind (workers/hidden-line-job.ts HIDDEN_LINE_JOB). */
export const HIDDEN_LINE_JOB_KIND = 'hidden_line';

export type SavedViewRef = Pick<SavedView, 'id' | 'name' | 'position' | 'target' | 'up'>;

export type RunHiddenLine = (input: HiddenLineJobInput) => Promise<SheetSegment[]>;

const xyz = (v: unknown): v is readonly [number, number, number] =>
  Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n));

/** The saved views of a camera-views answer (`{ views: [...] }`); null when the answer is not one. */
export function readSavedViews(body: unknown): SavedViewRef[] | null {
  const views = (body as { views?: unknown } | null)?.views;
  if (!Array.isArray(views)) return null;
  const out: SavedViewRef[] = [];
  for (const raw of views) {
    if (typeof raw !== 'object' || raw === null) continue;
    const v = raw as Record<string, unknown>;
    if (typeof v.id !== 'string' || typeof v.name !== 'string') continue;
    if (!xyz(v.position) || !xyz(v.target) || !xyz(v.up)) continue;
    out.push({ id: v.id, name: v.name, position: v.position, target: v.target, up: v.up });
  }
  return out;
}

/** The worker the drawings run on, made on the first job (one worker, as the sheet renderer's). */
export function createHiddenLineRunner(): { run: RunHiddenLine; dispose(): void } {
  let pool: WorkerPool | null = null;
  return {
    run: (input) => {
      pool ??= createWorkerPool({
        create: () =>
          new Worker(new URL('../../workers/hidden-line.worker.ts', import.meta.url), { type: 'module' }),
        size: 1,
      });
      return pool.run<SheetSegment[]>(HIDDEN_LINE_JOB_KIND, input);
    },
    dispose() {
      pool?.dispose();
      pool = null;
    },
  };
}
