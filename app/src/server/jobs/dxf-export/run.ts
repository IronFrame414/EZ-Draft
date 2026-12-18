// EZD-913 (08 Exports "CAD | DXF | Model and sheets as DXF | Export"; vault/build/assumptions/EZD-913.md Settled "Export
// menu entry, permission, tick box, event", "What is written", "Sheets"): the CAD (DXF) run of the export job (kind
// `export`, payload `{ cad: { level } }`; handlers/pdf-export.ts hands it here), so its file downloads as the PDFs do.
//
// With the secret key, every query filtered by the job's tenant and project:
// 1. The project's address and its live model objects.
// 2. Model space: the open floor's plan (`level`; null, or a floor since deleted, the lowest floor), every status, as
//    the plan draws it (workers/sheet-job.ts viewportDrawingList, no view).
// 3. Sheets: the permit set's pages, built as the PDF export builds them (pdf-export/set-pages.ts), so the sheets in the
//    DXF are the ones in the PDF.
// EZD-2174 (AC-EZD-2174-1): each sheet carries the clouds the Sheets preview shows on it for the revision being drafted:
//    its manual clouds and the clouds around its changed notes (pdf-export/revision-print.ts draftNoteChanges,
//    withRevisionClouds), on their own layer (write-dxf.ts).
// 4. One file, "{address} CAD.dxf", at <tenant>/<project>/<job>/cad.dxf in the exports bucket (dxf-export/write-dxf.ts).
// Safe to run twice: the path is fixed by the job id and written with upsert; the text holds no time.
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseStoredObject, type StoredObject } from '@ezdraft/geometry';
import { viewportDrawingList } from '../../../workers/sheet-job';
import type { Database } from '../../db/database.types';
import { JobError } from '../errors';
import { buildSetPages } from '../pdf-export/set-pages';
import { draftNoteChanges, withRevisionClouds, type DraftNotes, type ReadVersionObjects } from '../pdf-export/revision-print';
import { DEFAULT_PLAN_SCALE, sheetPlanScale, writeDxf, type DxfStatus } from './write-dxf';

type Db = SupabaseClient<Database>;

export type CadExportPayload = { level: string | null };

export const CAD_FILE_KEY = 'cad';
export const DXF_CONTENT_TYPE = 'application/dxf';

// "336 Golfview Rd CAD.dxf" (wording for Josh, assumptions EZD-913). A slash or backslash in the address would read as
// a folder when saved, so it becomes a dash (as the Scope PDF's name).
export function cadFileName(address: string): string {
  return `${address.trim().replace(/[\\/]/g, '-')} CAD.dxf`;
}

// The open floor: `level` while it is a live floor, else the lowest floor (by order, then id); null without a floor.
export function cadLevel(objects: readonly StoredObject[], level: string | null): string | null {
  const floors: { id: string; order: number }[] = [];
  for (const o of objects) {
    if (o.type !== 'floor') continue;
    const r = parseStoredObject(o);
    if (r.ok && r.object.type === 'floor') floors.push({ id: r.object.id, order: r.object.data.order });
  }
  if (level !== null) {
    const hit = floors.find((f) => f.id.toLowerCase() === level.toLowerCase());
    if (hit !== undefined) return hit.id;
  }
  floors.sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return floors[0]?.id ?? null;
}

// Each object's status (lower-case id), for flagged items.
function statuses(objects: readonly StoredObject[]): Map<string, DxfStatus> {
  const out = new Map<string, DxfStatus>();
  for (const o of objects) {
    const s = (o.data as { status?: unknown } | null)?.status;
    if (s === 'existing' || s === 'demo' || s === 'new') out.set(o.id.toLowerCase(), s);
  }
  return out;
}

export type CadFile = {
  name: string;
  key: string;
  sheets: string[];
  bucket: 'exports';
  path: string;
};

// The DXF text of a project's objects. The permit set's pages read nothing from `db` (it is read only for a client
// set's countertop names).
export async function cadDxf(
  db: Db,
  input: {
    tenantId: string;
    projectId: string;
    objects: readonly StoredObject[];
    scopeTrades: readonly string[];
    level: string | null;
    // EZD-2174: the revision being drafted and its changed notes; absent, none (manual clouds print with no delta).
    draft?: DraftNotes;
  },
): Promise<{ text: string; sheets: string[] }> {
  const { data, sheets, pages } = await buildSetPages(db, {
    tenantId: input.tenantId,
    projectId: input.projectId,
    objects: input.objects,
    scopeTrades: input.scopeTrades,
    kind: 'permit',
  });
  withRevisionClouds(pages, data, { revNo: input.draft?.rev ?? null, delta: input.draft?.changed ?? [] });
  const level = cadLevel(input.objects, input.level);
  const dxfSheets = sheets.map((s) => {
    const page = pages.get(s.number)!;
    return {
      number: s.number,
      planScale: sheetPlanScale(page),
      viewports: page.viewports,
      ...(page.clouds === undefined ? {} : { clouds: page.clouds }),
    };
  });
  const status = statuses(input.objects);
  const text = writeDxf({
    size: data.size,
    model: level === null ? null : viewportDrawingList(input.objects, level),
    modelScale: dxfSheets.find((s) => s.planScale !== null)?.planScale ?? DEFAULT_PLAN_SCALE,
    sheets: dxfSheets,
    statusOf: (id) => status.get(id.toLowerCase()),
  });
  return { text, sheets: sheets.map((s) => s.number) };
}

export async function writeCadFile(
  db: Db,
  input: { tenantId: string; projectId: string; dir: string; level: string | null },
  deps: {
    readObjects: (db: Db, tenantId: string, projectId: string) => Promise<StoredObject[]>;
    readVersionObjects: ReadVersionObjects;
  },
): Promise<CadFile> {
  const project = await db
    .from('project')
    .select('address, scope_trades')
    .eq('tenant_id', input.tenantId)
    .eq('id', input.projectId)
    .maybeSingle();
  if (project.error) throw project.error;
  if (project.data === null) throw new JobError('project_not_found', { retry: false });
  const objects = await deps.readObjects(db, input.tenantId, input.projectId);
  const draft = await draftNoteChanges(
    db,
    { tenantId: input.tenantId, projectId: input.projectId, objects },
    deps.readVersionObjects,
  );
  const { text, sheets } = await cadDxf(db, {
    draft,
    tenantId: input.tenantId,
    projectId: input.projectId,
    objects,
    scopeTrades: project.data.scope_trades,
    level: input.level,
  });
  const path = `${input.dir}/${CAD_FILE_KEY}.dxf`;
  const { error } = await db.storage
    .from('exports')
    .upload(path, new TextEncoder().encode(text), { contentType: DXF_CONTENT_TYPE, upsert: true });
  if (error) throw new JobError('storage_unavailable', { retry: true });
  return { name: cadFileName(project.data.address), key: CAD_FILE_KEY, sheets, bucket: 'exports', path };
}
