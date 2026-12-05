// EZD-909a (phase-09 EZD-909a "choosing another pair queues the same job for that pair and caches the result";
// vault/build/assumptions/EZD-909a.md Settled "When it runs"; S11 Permissions "View: View projects"): a member asks
// for the change list of a pair of versions (Compared, then Current) through public.request_reference_diff, which
// answers a queued or ready pair as it is and queues a new or failed pair with one diff job. A queued job starts a run
// after the response (kickJobRunner, as enqueueJob does).
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../db/database.types';
import { kickJobRunner } from '../jobs/kick';
import { effectiveDefaults } from '../../lib/defaults/values';
import { projectCopyOf } from '../defaults/defaults';

export type RequestReferenceDiffResult =
  | { ok: true; diffId: string; status: 'queued' | 'ready'; queued: boolean }
  | { ok: false; code: 'permission_denied' | 'reference_not_found' | 'invalid_input' };

export async function requestReferenceDiff(
  client: SupabaseClient<Database>,
  input: { projectId: string; fromVersionId: string; toVersionId: string },
  options: { kick?: () => void } = {},
): Promise<RequestReferenceDiffResult> {
  const { data, error } = await client.rpc('request_reference_diff', {
    p_project: input.projectId,
    p_from: input.fromVersionId,
    p_to: input.toVersionId,
  });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    if (error.code === 'P0002') return { ok: false, code: 'reference_not_found' };
    if (error.code === '22023' || error.code === '22P02') return { ok: false, code: 'invalid_input' };
    throw error;
  }
  const row = (data ?? [])[0];
  if (!row) throw new Error('request_reference_diff answered no row');
  if (row.queued) (options.kick ?? kickJobRunner)();
  return { ok: true, diffId: row.diff_id, status: row.status as 'queued' | 'ready', queued: row.queued };
}

// EZD-909b (S11 Change summary, Changes list; vault/build/assumptions/EZD-909b.md Settled "A pair still building, or
// failed", "AC tests"; vault/build/assumptions/EZD-909a.md Settled "Tolerance while Defaults is Not set"): the member's
// read of one pair, under RLS (the session client). It never queues: a failed pair stays failed until Retry asks
// again. A queued pair answers the diff job still waiting for it (queued or running), so the browser watches that job
// over the project channel; null when the job is gone (the next request queues the pair again). `toleranceSet` is
// false while Defaults `reference_change_tolerance` is Not set (the inspector then shows "Set in Defaults").
export type ReferenceDiffRead = {
  id: string;
  status: 'queued' | 'ready' | 'failed';
  error: string | null;
  changes: unknown[];
  affectedMarkupIds: string[];
  affectedObjectIds: string[];
  toleranceUsed: number | null;
  builtAt: string | null;
  jobId: string | null;
  toleranceSet: boolean;
};

const TOLERANCE_KEY = 'reference_change_tolerance';

async function toleranceIsSet(
  client: SupabaseClient<Database>,
  tenantId: string,
  projectId: string,
): Promise<boolean> {
  const [tenant, project] = await Promise.all([
    client.from('tenant').select('defaults').eq('id', tenantId).maybeSingle(),
    client.from('project').select('settings').eq('id', projectId).maybeSingle(),
  ]);
  if (tenant.error) throw tenant.error;
  if (project.error) throw project.error;
  const stored = tenant.data?.defaults;
  const v = effectiveDefaults(
    typeof stored === 'object' && stored !== null && !Array.isArray(stored)
      ? (stored as Record<string, unknown>)
      : {},
    projectCopyOf(project.data?.settings),
  )[TOLERANCE_KEY];
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

/** The pair (Compared `fromVersionId`, Current `toVersionId`) of reference `referenceId`, or null when not asked yet. */
export async function readReferenceDiff(
  client: SupabaseClient<Database>,
  input: { projectId: string; referenceId: string; fromVersionId: string; toVersionId: string },
): Promise<ReferenceDiffRead | null> {
  const { data, error } = await client
    .from('reference_diff')
    .select(
      'id, tenant_id, status, error, changes, affected_markup_ids, affected_object_ids, tolerance_used, built_at',
    )
    .eq('project_id', input.projectId)
    .eq('reference_id', input.referenceId)
    .eq('from_version_id', input.fromVersionId)
    .eq('to_version_id', input.toVersionId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const [job, toleranceSet] = await Promise.all([
    data.status === 'queued'
      ? client
          .from('job')
          .select('id')
          .eq('project_id', input.projectId)
          .eq('kind', 'diff')
          .in('status', ['queued', 'running'])
          .eq('payload->>fromVersionId', input.fromVersionId)
          .eq('payload->>toVersionId', input.toVersionId)
          .order('created_at', { ascending: false })
          .limit(1)
      : Promise.resolve({ data: [] as { id: string }[], error: null }),
    toleranceIsSet(client, data.tenant_id, input.projectId),
  ]);
  if (job.error) throw job.error;
  return {
    id: data.id,
    status: data.status as ReferenceDiffRead['status'],
    error: data.error,
    changes: Array.isArray(data.changes) ? (data.changes as unknown[]) : [],
    affectedMarkupIds: data.affected_markup_ids ?? [],
    affectedObjectIds: data.affected_object_ids ?? [],
    toleranceUsed: data.tolerance_used === null ? null : Number(data.tolerance_used),
    builtAt: data.built_at,
    jobId: job.data?.[0]?.id ?? null,
    toleranceSet,
  };
}

/** Both versions are ready versions of `referenceId` in the project, and not the same one (read under RLS). */
export async function isReferencePair(
  client: SupabaseClient<Database>,
  input: { projectId: string; referenceId: string; fromVersionId: string; toVersionId: string },
): Promise<boolean> {
  if (input.fromVersionId === input.toVersionId) return false;
  const { data, error } = await client
    .from('reference_drawing')
    .select('id')
    .eq('project_id', input.projectId)
    .eq('reference_id', input.referenceId)
    .eq('status', 'ready')
    .in('id', [input.fromVersionId, input.toVersionId]);
  if (error) throw error;
  return (data ?? []).length === 2;
}
