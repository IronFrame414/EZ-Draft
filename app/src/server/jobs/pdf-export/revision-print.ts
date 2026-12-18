// EZD-718 (09h Revision rules "Changed objects clouded with delta tag automatically"; AC-EZD-718-1 "Edit after Rev 0,
// send to client → Rev 1 with clouds on exactly the changed objects"; vault/build/assumptions/EZD-718.md Settled
// "Which objects count as changed", "Which clouds a sheet shows"): what a permit revision after Rev 0 prints, shared by
// the PDF export (an issue) and the client sheet images (a client send), so both carry the same clouds.
// - revisionPrint: the revision's changed objects (permit_revision.delta_object_ids) and the ones it removed, as the
//   revision before it stored them (the pages place their clouds where they stood).
// - withRevisionClouds: each page's clouds around those objects in every viewport that draws them, less those removed
//   by hand for the revision.
// EZD-2174 (AC-EZD-2174-1; spec readiness audit 2026-12-17 N1): withRevisionClouds also adds each sheet's manual clouds
// and the automatic clouds around its changed notes, from the function the Sheets preview uses (annotationClouds), so
// the PDF, the client sheet images and the DXF carry them at the place and with the delta the preview shows. It runs
// for every permit print: before Rev 1 a manual cloud prints with no delta.
// - draftNoteChanges: for the DXF (a live-model export with no revision of its own), the revision being drafted and
//   the sheet notes changed in it, worked out as private.revision_draft does for notes (the tracked ids whose note
//   differs from the one in the last sent revision's frozen version).
import type { SupabaseClient } from '@supabase/supabase-js';
import type { SheetSetData, StoredObject } from '@ezdraft/geometry';
import type { Database } from '../../db/database.types';
import { annotationClouds, hiddenCloudIds, printedClouds, type SheetCloud } from '../../../lib/sheets/revision-clouds';
import { viewportObjectRects, type PdfSheet } from './write-pdf';

type Db = SupabaseClient<Database>;

export type ReadVersionObjects = (
  db: Db,
  tenantId: string,
  projectId: string,
  versionId: string,
) => Promise<StoredObject[]>;

export type RevisionPrint = { revNo: number; delta: string[]; removed: StoredObject[] };

// The revision `revNo` (>= 1) of the project's permit set: its delta and removed objects (none for Rev 0).
export async function revisionPrint(
  db: Db,
  input: { tenantId: string; projectId: string; revNo: number; objects: readonly StoredObject[] },
  readVersionObjects: ReadVersionObjects,
): Promise<RevisionPrint> {
  const { tenantId, projectId, revNo } = input;
  if (revNo < 1) return { revNo, delta: [], removed: [] };
  const { data, error } = await db
    .from('permit_revision')
    .select('delta_object_ids')
    .eq('tenant_id', tenantId)
    .eq('project_id', projectId)
    .eq('rev_no', revNo)
    .maybeSingle();
  if (error) throw error;
  const delta = (data?.delta_object_ids ?? []).map((id) => id.toLowerCase());
  const present = new Set(input.objects.map((o) => o.id.toLowerCase()));
  const gone = new Set(delta.filter((id) => !present.has(id)));
  if (gone.size === 0) return { revNo, delta, removed: [] };
  const before = await db
    .from('permit_revision')
    .select('model_version_id')
    .eq('tenant_id', tenantId)
    .eq('project_id', projectId)
    .lt('rev_no', revNo)
    .order('rev_no', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (before.error) throw before.error;
  if (before.data === null) return { revNo, delta, removed: [] };
  const old = await readVersionObjects(db, tenantId, projectId, before.data.model_version_id);
  return { revNo, delta, removed: old.filter((o) => gone.has(o.id.toLowerCase())) };
}

// The permit revision a frozen version was sent as, Rev 1 or later; null for Rev 0 or a version no revision holds.
export async function revisionOfVersion(
  db: Db,
  tenantId: string,
  projectId: string,
  versionId: string,
): Promise<number | null> {
  const { data, error } = await db
    .from('permit_revision')
    .select('rev_no')
    .eq('tenant_id', tenantId)
    .eq('project_id', projectId)
    .eq('model_version_id', versionId)
    .order('rev_no', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data === null || data.rev_no < 1 ? null : data.rev_no;
}

// The pages with the revision's clouds: on each page that draws a changed object, around each changed note, and each
// manual cloud. `print.revNo` is the revision printed (0 or null before Rev 1: manual clouds only, with no delta).
export function withRevisionClouds(
  pages: Map<string, PdfSheet>,
  data: SheetSetData,
  print: { revNo: number | null; delta: readonly string[] },
): void {
  const rev = print.revNo !== null && print.revNo >= 1 ? print.revNo : null;
  const hidden = rev === null ? new Set<string>() : hiddenCloudIds(data, rev);
  const changed = new Set(rev === null ? [] : print.delta.map((id) => id.toLowerCase()));
  for (const id of hidden) changed.delete(id);
  const annotations = data.annotations ?? [];
  for (const [n, page] of pages) {
    const clouds: SheetCloud[] =
      rev === null ? [] : printedClouds(page.viewports.map(viewportObjectRects), print.delta, hidden, rev);
    clouds.push(...annotationClouds(annotations.filter((a) => a.sheet === n), changed, print.revNo));
    if (clouds.length > 0) pages.set(n, { ...page, clouds });
  }
}

// JSON text with object keys in order, so two notes compare as jsonb values do.
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v !== null && typeof v === 'object')
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  return JSON.stringify(v) ?? 'null';
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Every sheet set's notes other than clouds, by lower-case id (private.revision_sheet_notes).
function sheetNotes(objects: readonly StoredObject[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const o of objects) {
    if (o.type !== 'sheet_set') continue;
    const list = (o.data as { annotations?: unknown } | null)?.annotations;
    if (!Array.isArray(list)) continue;
    for (const e of list) {
      if (e === null || typeof e !== 'object' || Array.isArray(e)) continue;
      const { id, kind } = e as { id?: unknown; kind?: unknown };
      if (kind === 'cloud' || typeof id !== 'string' || !UUID.test(id)) continue;
      const key = id.toLowerCase();
      if (!out.has(key)) out.set(key, canonical(e));
    }
  }
  return out;
}

export type DraftNotes = { rev: number | null; changed: string[] };

// The permit set's draft revision (one more than the newest sent; null before Rev 0) and the sheet notes changed in it
// (lower-case ids), from the live objects.
export async function draftNoteChanges(
  db: Db,
  input: { tenantId: string; projectId: string; objects: readonly StoredObject[] },
  readVersionObjects: ReadVersionObjects,
): Promise<DraftNotes> {
  const { tenantId, projectId } = input;
  const last = await db
    .from('permit_revision')
    .select('rev_no, model_version_id')
    .eq('tenant_id', tenantId)
    .eq('project_id', projectId)
    .order('rev_no', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (last.error) throw last.error;
  if (last.data === null) return { rev: null, changed: [] };
  const rev = last.data.rev_no + 1;
  const tracked = await db
    .from('revision_change')
    .select('object_id')
    .eq('tenant_id', tenantId)
    .eq('project_id', projectId);
  if (tracked.error) throw tracked.error;
  const now = sheetNotes(input.objects);
  const ids = tracked.data.map((r) => r.object_id.toLowerCase()).filter((id) => now.has(id));
  if (ids.length === 0) return { rev, changed: [] };
  const then = sheetNotes(await readVersionObjects(db, tenantId, projectId, last.data.model_version_id));
  return { rev, changed: ids.filter((id) => now.get(id) !== then.get(id)).sort() };
}
