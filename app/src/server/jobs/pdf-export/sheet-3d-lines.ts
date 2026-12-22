// EZD-3096 (spec "Sheets and export > Export": "PDF with vector linework and searchable text"; spec additions
// 2026-12-19-model-2-5d-build-spec.md "Export": "A 3D line drawing can be placed on a sheet as true vector lines with
// hidden lines removed"; behavior test 13; AC-EZD-3096-1 to -4): a sheet's 3D line drawings for its PDF page. Each '3d'
// viewport (EZD-3095) is worked out as the Sheets screen works it (lib/sheets/viewport-3d.ts sheet3dDrawings): the
// saved view's camera and the viewport's floor, run through the hidden-line job's own function (EZD-3094,
// workers/hidden-line-job.ts runHiddenLine, here in process instead of in a worker), fitted to the viewport's column.
// The page strokes the lines as PDF paths (write-pdf.ts drawSheet); no image of the 3D view is placed.
//
// The saved views are read from camera_view for the company and the project (the jobs client bypasses RLS, so both
// are named). Saved views are not versioned: a frozen version prints with the views as they are now; a view since
// deleted draws empty, as on the Sheets screen (vault/build/assumptions/EZD-3096.md).
import type { SupabaseClient } from '@supabase/supabase-js';
import type { SheetArea, StoredObject } from '@ezdraft/geometry';
import type { Database } from '../../db/database.types';
import type { SheetViewport } from '../../../lib/sheets/viewport';
import {
  objectsMap,
  sheet3dDrawings,
  type RunView3d,
  type View3dCamera,
  type View3dItem,
} from '../../../lib/sheets/viewport-3d';

type Db = SupabaseClient<Database>;

const xyz = (v: unknown): v is [number, number, number] =>
  Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n));

/** The project's saved views' cameras (camera_view of the company and project). */
export async function readSavedViewCameras(db: Db, tenantId: string, projectId: string): Promise<View3dCamera[]> {
  const { data, error } = await db
    .from('camera_view')
    .select('id, position, target, up')
    .eq('tenant_id', tenantId)
    .eq('project_id', projectId);
  if (error) throw error;
  const out: View3dCamera[] = [];
  for (const row of (data ?? []) as { id: string; position: unknown; target: unknown; up: unknown }[])
    if (xyz(row.position) && xyz(row.target) && xyz(row.up))
      out.push({ id: row.id, position: row.position, target: row.target, up: row.up });
  return out;
}

/** The hidden-line job's function, loaded on first use so the edge projection library loads only for a 3D drawing. */
export const runHiddenLineInProcess: RunView3d = async (input) => {
  const { runHiddenLine } = await import('../../../workers/hidden-line-job');
  return runHiddenLine(input);
};

/**
 * One sheet's 3D line drawings: each '3d' viewport of `viewports` fitted to its area in `areas` (the column a plan in
 * its place prints in). None when the sheet has no '3d' viewport.
 */
export async function sheet3dLines(o: {
  objects: readonly StoredObject[];
  viewports: readonly SheetViewport[];
  areas: readonly SheetArea[];
  views: readonly View3dCamera[];
  run?: RunView3d;
}): Promise<View3dItem[]> {
  if (!o.viewports.some((v) => v.kind === '3d')) return [];
  return sheet3dDrawings({
    objects: objectsMap(o.objects),
    areas: o.areas,
    viewports: o.viewports,
    views: o.views,
    known: true,
    run: o.run ?? runHiddenLineInProcess,
  });
}
