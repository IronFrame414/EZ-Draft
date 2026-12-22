// EZD-3095 (spec additions 2026-12-19-model-2-5d-build-spec.md "Export": "A 3D line drawing can be placed on a sheet as
// true vector lines with hidden lines removed"; spec "Storage": sheets are never stored): a '3d' viewport's drawing. The
// viewport names a saved 3D view (camera_view); its segments come from the hidden-line job (EZD-3094,
// workers/hidden-line-job.ts) for that view's camera and the viewport's floor, and are scaled to fit the viewport's
// column of the drawing area as lines in the dark pen. Nothing here is stored.
// EZD-3096 (AC-EZD-3096-3 "The segments drawn on the PDF page equal the preview's segments for the same model and view,
// at the same place in the viewport"): moved here from lazy/sheets-screen/sheet-viewport-3d.ts so the Sheets screen
// (through its worker) and the PDF job (pdf-export/sheet-3d-lines.ts, calling the job's function in process) fit the
// same segments with the same code. No DOM, no worker.
import { SHEET_PEN_IN, parseStoredObject, type SheetArea, type StoredObject } from '@ezdraft/geometry';
import type { Objects } from '../../editor/model/patches';
import type { SheetViewport } from './viewport';

/** The dark pen: black at the sheet's "beyond" width (0.18 mm), the width of edges seen in a view. */
export const VIEW3D_INK = '#000000';
export const VIEW3D_PEN_IN = SHEET_PEN_IN.beyond;
/** The drawing keeps this share of the viewport's smaller side clear on every side. */
export const VIEW3D_INSET = 0.05;

type Xyz = readonly [number, number, number];
/** A saved view's camera, as the 3D view's navigation states it (model inches, x east, y north, z up). */
export type View3dCamera = { id: string; position: Xyz; target: Xyz; up: Xyz };

/** One segment of the hidden-line drawing (drawing inches, y up), as the job answers it. */
export type View3dSegment = { a: { x: number; y: number }; b: { x: number; y: number } };

export type SheetLine = { x1: number; y1: number; x2: number; y2: number };

/** One 3D viewport of a sheet as drawn: its index in the sheet's list, its view and its lines (paper inches). */
export type View3dItem = { index: number; savedView: string; missing: boolean; lines: SheetLine[] };

/** The hidden-line job's input (workers/hidden-line-job.ts HiddenLineJobInput) and answer. */
export type View3dJobInput = {
  objects: readonly StoredObject[];
  camera: { position: Xyz; target: Xyz; up: Xyz };
};
export type RunView3d = (input: View3dJobInput) => Promise<View3dSegment[]>;

/**
 * The segments (drawing inches, y up) scaled alike in x and y to fit `area` (paper inches, y down) less its inset, and
 * centred in it. No segments give no lines.
 */
export function fitSegments(segments: readonly View3dSegment[], area: SheetArea): SheetLine[] {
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
 * The floor a viewport draws, by the editor's rule (editor/floors/floors.ts resolveOpenFloor, which code here may not
 * import, EZD-020): the chosen floor when it is still a floor (in its stored spelling, case aside), else the lowest
 * (by order, then id), else null.
 */
export function openFloorOf(objects: Objects, chosen: string | null): string | null {
  const floors: { id: string; order: number }[] = [];
  for (const [id, value] of objects) {
    if (value.type !== 'floor') continue;
    const r = parseStoredObject({ id, type: value.type, schema_version: value.schemaVersion, data: value.data });
    if (r.ok && r.object.type === 'floor') floors.push({ id, order: r.object.data.order });
  }
  floors.sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (chosen !== null) {
    const hit = floors.find((f) => f.id.toLowerCase() === chosen.toLowerCase());
    if (hit !== undefined) return hit.id;
  }
  return floors[0]?.id ?? null;
}

/**
 * The stored objects one drawing works from: those on the viewport's floor (the lowest when it names none or a floor
 * since deleted), and those that name no floor. None when the model has no floor.
 */
export function floorObjects(objects: Objects, level: string | null): StoredObject[] {
  const floor = openFloorOf(objects, level);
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

/** Stored objects as the model store holds them (id to value), for floorObjects. */
export function objectsMap(objects: readonly StoredObject[]): Objects {
  return new Map(
    objects.map((o) => [o.id, { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> }]),
  );
}

const viewOf = (views: readonly View3dCamera[], id: string) =>
  views.find((v) => v.id.toLowerCase() === id.toLowerCase());

/**
 * A sheet's 3D drawings: each '3d' viewport's segments from `run`, fitted to its column (`areas`, one per viewport in
 * list order, so a 3D drawing stands where a plan in its place would). A viewport whose saved view is not among `views`
 * (deleted) is `missing` and draws empty while `views` is the full list (`known`); a job that fails draws empty too.
 */
export async function sheet3dDrawings(o: {
  objects: Objects;
  areas: readonly SheetArea[];
  viewports: readonly SheetViewport[];
  views: readonly View3dCamera[];
  known: boolean;
  run: RunView3d;
}): Promise<View3dItem[]> {
  const jobs = o.viewports.map(async (vp, index): Promise<View3dItem | null> => {
    if (vp.kind !== '3d' || vp.savedView === undefined) return null;
    const savedView = vp.savedView;
    const view = viewOf(o.views, savedView);
    const area = o.areas[index];
    if (view === undefined || area === undefined) return { index, savedView, missing: o.known, lines: [] };
    const camera = { position: view.position, target: view.target, up: view.up };
    let segments: View3dSegment[] = [];
    try {
      segments = await o.run({ objects: floorObjects(o.objects, vp.level), camera });
    } catch {
      segments = [];
    }
    return { index, savedView, missing: false, lines: fitSegments(segments, area) };
  });
  return (await Promise.all(jobs)).filter((x): x is View3dItem => x !== null);
}
