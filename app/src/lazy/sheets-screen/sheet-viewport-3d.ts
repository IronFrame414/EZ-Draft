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
import { SHEET_PEN_IN, type SheetArea, type StoredObject } from '@ezdraft/geometry';
import { createWorkerPool, type WorkerPool } from '../../editor/workers/worker-pool';
import { resolveOpenFloor } from '../../editor/floors/floors';
import type { Objects } from '../../editor/model/patches';
import type { SheetViewport } from '../../lib/sheets/viewport';
import type { SheetSegment } from '../edge-projection';
import type { HiddenLineJobInput } from '../../workers/hidden-line-job';
import type { SavedView } from '../scene-3d/saved-views';

/** The hidden-line job's kind (workers/hidden-line-job.ts HIDDEN_LINE_JOB). */
export const HIDDEN_LINE_JOB_KIND = 'hidden_line';

/** The dark pen: black at the sheet's "beyond" width (0.18 mm), the width of edges seen in a view. */
export const VIEW3D_INK = '#000000';
export const VIEW3D_PEN_IN = SHEET_PEN_IN.beyond;
/** The drawing keeps this share of the viewport's smaller side clear on every side. */
export const VIEW3D_INSET = 0.05;

export type SavedViewRef = Pick<SavedView, 'id' | 'name' | 'position' | 'target' | 'up'>;

export type SheetLine = { x1: number; y1: number; x2: number; y2: number };

/** One 3D viewport of the open sheet as drawn: its index in the sheet's list, its view and its lines (paper inches). */
export type View3dItem = { index: number; savedView: string; missing: boolean; lines: SheetLine[] };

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

/**
 * The segments (drawing inches, y up) scaled alike in x and y to fit `area` (paper inches, y down) less its inset, and
 * centred in it. No segments give no lines.
 */
export function fitSegments(segments: readonly SheetSegment[], area: SheetArea): SheetLine[] {
  if (segments.length === 0) return [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of segments)
    for (const p of [s.a, s.b]) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
  const inset = VIEW3D_INSET * Math.min(area.width, area.height);
  const roomW = Math.max(0, area.width - 2 * inset);
  const roomH = Math.max(0, area.height - 2 * inset);
  const w = maxX - minX;
  const h = maxY - minY;
  const fit = Math.min(w > 0 ? roomW / w : Infinity, h > 0 ? roomH / h : Infinity);
  const k = Number.isFinite(fit) ? fit : 0;
  const cx = area.x + area.width / 2;
  const cy = area.y + area.height / 2;
  const mx = (minX + maxX) / 2;
  const my = (minY + maxY) / 2;
  return segments.map((s) => ({
    x1: cx + (s.a.x - mx) * k,
    y1: cy - (s.a.y - my) * k,
    x2: cx + (s.b.x - mx) * k,
    y2: cy - (s.b.y - my) * k,
  }));
}

/**
 * The stored objects one drawing works from: those on the viewport's floor (the lowest when it names none or a floor
 * since deleted), and those that name no floor. None when the model has no floor.
 */
export function floorObjects(objects: Objects, level: string | null): StoredObject[] {
  const floor = resolveOpenFloor(objects, level);
  if (floor === null) return [];
  const want = floor.toLowerCase();
  const out: StoredObject[] = [];
  for (const [id, v] of objects) {
    const at = (v.data as { level?: unknown } | null)?.level;
    if (typeof at === 'string' && at.toLowerCase() !== want) continue;
    out.push({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
  }
  return out;
}

const viewOf = (views: readonly SavedViewRef[], id: string) =>
  views.find((v) => v.id.toLowerCase() === id.toLowerCase());

/**
 * The open sheet's 3D drawings: each '3d' viewport's segments from `run`, fitted to its column (`areas`, the sheet
 * renderer's sheetViewportAreas, so a 3D drawing stands where a plan in its place would). A viewport whose saved
 * view is not among `views` (deleted) is `missing` and draws empty while `views` is the route's list (`known`); a job
 * that fails draws empty too.
 */
export async function sheet3dDrawings(o: {
  objects: Objects;
  areas: readonly SheetArea[];
  viewports: readonly SheetViewport[];
  views: readonly SavedViewRef[];
  known: boolean;
  run: RunHiddenLine;
}): Promise<View3dItem[]> {
  const jobs = o.viewports.map(async (vp, index): Promise<View3dItem | null> => {
    if (vp.kind !== '3d' || vp.savedView === undefined) return null;
    const savedView = vp.savedView;
    const view = viewOf(o.views, savedView);
    const area = o.areas[index];
    if (view === undefined || area === undefined) return { index, savedView, missing: o.known, lines: [] };
    const camera = { position: view.position, target: view.target, up: view.up };
    let segments: SheetSegment[] = [];
    try {
      segments = await o.run({ objects: floorObjects(o.objects, vp.level), camera });
    } catch {
      segments = [];
    }
    return { index, savedView, missing: false, lines: fitSegments(segments, area) };
  });
  return (await Promise.all(jobs)).filter((x): x is View3dItem => x !== null);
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
