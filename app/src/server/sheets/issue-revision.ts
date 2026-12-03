// EZD-717 (S13 Controls "Issue Rev n"; W11 3-4; 09h Revision rules; 03c permit_revision, electrical_calc;
// AC-EZD-717-1): the issue's database calls, under the member's session so RLS and the definer functions decide.
// - loadPermitRevisions: the project's issued revisions, oldest first (permit_revision RLS: another company's project,
//   or one out of scope, reads as none).
// - issuePermitSet: public.issue_permit_set (supabase/migrations/20261126230000_issue_permit_revision.sql): a frozen
//   checkpoint of the saved working copy named "Rev N", the permit_revision row, the electrical_calc row when given
//   and the plan_set.issued event_log row, all in one transaction.
// - EZD-724: issuePermitSet's sheetSet, when given, carries the drawn-only dimensions the issue clears (its
//   data.acknowledgedDimensions): the function merges them into the stored permit set under the edit lock, or stores
//   the default permit set with them under sheetSet.id, before the checkpoint, so "Rev N" holds them (migration
//   20261128200000_issue_acknowledges_dimensions.sql).
// - EZD-724: loadPermitSet: the project's stored permit sheet_set object (the lowest live id, as the set selector reads
//   it), or null while the set is the default.
// - EZD-736 (Q-0209; assumptions EZD-736 Settled "For an issue it is also kept on permit_revision"): issuePermitSet's
//   acknowledged, when true, has the function keep who ticked the responsibility box and when on the new
//   permit_revision row and write the plan_set.responsibility_acknowledged event_log row in the issue's transaction
//   (migration 20261202140000_issue_responsibility_acknowledgement.sql); loadPermitRevisions reads them back.
// - attachRevisionExport: records the issue's PDF export job once.
// - EZD-718: loadPermitRevisions also reads each revision's sent_to and delta; loadClientVersions reads the client
//   sends (Version N) for the revision log. loadRevisionDraft: the objects changed since the last sent revision, as the next send numbers them
//   (public.revision_draft_objects, supabase/migrations/20261202180000_revision_changes.sql); empty before Rev 0.
// - issuedPdf: the issued revision's export job and, once it is done, a signed link to its first file (the exports
//   bucket lets a member read only an issued revision's files, storage_exports_issued_select).
// - EZD-725 (09b "Accepted notes print in the issue log"; Q-0772; AC-EZD-725-1): loadPermitRevisions reads each
//   revision's issue log (null when not recorded); issuePermitSet's issueLog, the checklist warnings still open and the
//   dismissed dimension warning, goes to the function, which adds the code warnings accepted with a note on the
//   latest code check run and freezes the log with the revision (migration 20261202190000_issue_log.sql).
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  CURRENT_SCHEMA_VERSION,
  parseStoredObject,
  type ModelObject,
  type SheetSetData,
  type StoredObject,
} from '@ezdraft/geometry';
import { livePermitSet } from '../../lib/sheets/issue-checklist';
import type { Database, Json } from '../db/database.types';
import type { ClientVersion, IssuedRevision } from '../../lib/sheets/revisions';
import { issueLogOf, type checklistIssueLog } from '../../lib/sheets/revision-log';
import { signedDownloadUrl } from '../storage';

type Client = SupabaseClient<Database>;

export type ElectricalCalcInput = {
  case: 'existing' | 'proposed';
  method: 'standard' | 'optional';
  inputs: Record<string, unknown>;
  results: Record<string, unknown>;
};

export type IssueResult =
  | { ok: true; permitRevisionId: string; revNo: number; modelVersionId: string; issuedAt: string }
  | { ok: false; code: 'permission_denied' | 'project_not_found' | 'invalid_input' };

export async function loadPermitRevisions(client: Client, projectId: string): Promise<IssuedRevision[]> {
  const { data, error } = await client
    .from('permit_revision')
    .select(
      'id, rev_no, issued_at, description, model_version_id, export_job_id, acknowledged_name, acknowledged_at, sent_to, delta_object_ids, issue_log',
    )
    .eq('project_id', projectId)
    .order('rev_no');
  if (error) throw error;
  return data.map((r) => ({
    id: r.id,
    revNo: r.rev_no,
    issuedAt: r.issued_at,
    description: r.description,
    modelVersionId: r.model_version_id,
    exportJobId: r.export_job_id,
    acknowledgedBy: r.acknowledged_name,
    acknowledgedAt: r.acknowledged_at,
    sentTo: r.sent_to === 'client' ? 'client' : 'department',
    deltaObjectIds: (r.delta_object_ids ?? []).map((id) => id.toLowerCase()),
    issueLog: issueLogOf(r.issue_log),
  }));
}

// EZD-718: the project's client sends (Version N), oldest first; the revision log lists those before Rev 0.
export async function loadClientVersions(
  client: Client,
  projectId: string,
): Promise<ClientVersion[]> {
  const { data, error } = await client
    .from('model_version')
    .select('version_no, sent_at')
    .eq('project_id', projectId)
    .eq('is_sent', true)
    .order('version_no');
  if (error) throw error;
  const out: ClientVersion[] = [];
  for (const r of data)
    if (r.version_no !== null && r.sent_at !== null)
      out.push({ versionNo: r.version_no, sentAt: r.sent_at });
  return out;
}

export async function loadRevisionDraft(client: Client, projectId: string): Promise<string[]> {
  const { data, error } = await client.rpc('revision_draft_objects', { p_project: projectId });
  if (error) throw error;
  return (data ?? []).map((id) => id.toLowerCase());
}

// EZD-718 (Settled "Which objects count as changed": a removed object is clouded at its outline in the last sent
// version): the draft's removed objects as stored there (public.revision_removed_objects); empty before Rev 0.
export async function loadRevisionRemoved(client: Client, projectId: string): Promise<StoredObject[]> {
  const { data, error } = await client.rpc('revision_removed_objects', { p_project: projectId });
  if (error) throw error;
  if (!Array.isArray(data)) return [];
  const out: StoredObject[] = [];
  for (const o of data as { id?: unknown; type?: unknown; schema_version?: unknown; data?: unknown }[])
    if (typeof o?.id === 'string' && typeof o.type === 'string' && typeof o.schema_version === 'number')
      out.push({ id: o.id, type: o.type, schema_version: o.schema_version, data: o.data });
  return out;
}

export async function loadPermitSet(
  client: Client,
  projectId: string,
): Promise<{ id: string; data: SheetSetData } | null> {
  const { data, error } = await client
    .from('model_object')
    .select('object_id, type, schema_version, data')
    .eq('project_id', projectId)
    .eq('type', 'sheet_set')
    .eq('deleted', false);
  if (error) throw error;
  const sets: ModelObject[] = [];
  for (const r of data) {
    const p = parseStoredObject({ id: r.object_id, type: r.type, schema_version: r.schema_version, data: r.data });
    if (p.ok) sets.push(p.object);
  }
  return livePermitSet(sets);
}

const refused = (e: { code?: string; message?: string }): IssueResult | null => {
  if (e.code === '42501') return { ok: false, code: 'permission_denied' };
  if (e.code === 'P0002') return { ok: false, code: 'project_not_found' };
  if (e.code === '22023') return { ok: false, code: 'invalid_input' };
  return null;
};

export async function issuePermitSet(
  client: Client,
  input: {
    projectId: string;
    description: string | null;
    electrical: ElectricalCalcInput | null;
    ip: string | null;
    sheetSet?: { id: string; data: SheetSetData } | null;
    acknowledged?: boolean;
    issueLog?: ReturnType<typeof checklistIssueLog>;
  },
): Promise<IssueResult> {
  const { data, error } = await client.rpc('issue_permit_set', {
    p_project: input.projectId,
    p_description: input.description as string,
    p_electrical: input.electrical as Json,
    p_ip: input.ip as string,
    ...(input.acknowledged === true ? { p_acknowledged: true } : {}),
    ...(input.issueLog !== undefined ? { p_issue_log: input.issueLog as unknown as Json } : {}),
    ...(input.sheetSet
      ? {
          p_sheet_set: {
            id: input.sheetSet.id,
            schema_version: CURRENT_SCHEMA_VERSION,
            data: input.sheetSet.data,
          } as unknown as Json,
        }
      : {}),
  });
  if (error) {
    const r = refused(error);
    if (r !== null) return r;
    throw error;
  }
  const d = data as { permit_revision_id: string; rev_no: number; model_version_id: string; issued_at: string };
  return {
    ok: true,
    permitRevisionId: d.permit_revision_id,
    revNo: d.rev_no,
    modelVersionId: d.model_version_id,
    issuedAt: d.issued_at,
  };
}

export async function attachRevisionExport(client: Client, revisionId: string, jobId: string): Promise<void> {
  const { error } = await client.rpc('attach_permit_revision_export', { p_revision: revisionId, p_job: jobId });
  if (error) throw error;
}

export type IssuedPdf = {
  revNo: number;
  status: 'none' | 'queued' | 'running' | 'done' | 'failed';
  progress: number;
  // The first file's download name and a signed link (15 minutes), once the job is done.
  file: { name: string; url: string } | null;
};

type ExportResult = { files?: { name?: unknown; bucket?: unknown; path?: unknown }[] };

// The issued revision `revNo` of the project, or null when RLS shows none.
export async function issuedPdf(client: Client, projectId: string, revNo: number): Promise<IssuedPdf | null> {
  const rev = await client
    .from('permit_revision')
    .select('rev_no, export_job_id')
    .eq('project_id', projectId)
    .eq('rev_no', revNo)
    .maybeSingle();
  if (rev.error) throw rev.error;
  if (rev.data === null) return null;
  if (rev.data.export_job_id === null) return { revNo, status: 'none', progress: 0, file: null };
  const job = await client
    .from('job')
    .select('status, progress, result')
    .eq('id', rev.data.export_job_id)
    .maybeSingle();
  if (job.error) throw job.error;
  if (job.data === null) return { revNo, status: 'none', progress: 0, file: null };
  const status = job.data.status as IssuedPdf['status'];
  if (status !== 'done') return { revNo, status, progress: job.data.progress, file: null };
  const first = (job.data.result as ExportResult | null)?.files?.[0];
  if (
    first === undefined ||
    typeof first.name !== 'string' ||
    first.bucket !== 'exports' ||
    typeof first.path !== 'string'
  )
    return { revNo, status, progress: 100, file: null };
  const url = await signedDownloadUrl(client, { bucket: 'exports', path: first.path });
  return { revNo, status, progress: 100, file: { name: first.name, url } };
}
