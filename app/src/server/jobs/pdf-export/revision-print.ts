// EZD-718 (09h Revision rules "Changed objects clouded with delta tag automatically"; AC-EZD-718-1 "Edit after Rev 0,
// send to client → Rev 1 with clouds on exactly the changed objects"; vault/build/assumptions/EZD-718.md Settled
// "Which objects count as changed", "Which clouds a sheet shows"): what a permit revision after Rev 0 prints, shared by
// the PDF export (an issue) and the client sheet images (a client send), so both carry the same clouds.
// - revisionPrint: the revision's changed objects (permit_revision.delta_object_ids) and the ones it removed, as the
//   revision before it stored them (the pages place their clouds where they stood).
// - withRevisionClouds: each page's clouds around those objects in every viewport that draws them, less those removed
//   by hand for the revision.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { SheetSetData, StoredObject } from '@ezdraft/geometry';
import type { Database } from '../../db/database.types';
import { hiddenCloudIds, printedClouds } from '../../../lib/sheets/revision-clouds';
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

// The pages with the revision's clouds on each page that draws a changed object.
export function withRevisionClouds(
  pages: Map<string, PdfSheet>,
  data: SheetSetData,
  print: RevisionPrint,
): void {
  const hidden = hiddenCloudIds(data, print.revNo);
  for (const [n, page] of pages) {
    const clouds = printedClouds(page.viewports.map(viewportObjectRects), print.delta, hidden, print.revNo);
    if (clouds.length > 0) pages.set(n, { ...page, clouds });
  }
}
