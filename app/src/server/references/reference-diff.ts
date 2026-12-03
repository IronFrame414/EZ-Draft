// EZD-909a (phase-09 EZD-909a "choosing another pair queues the same job for that pair and caches the result";
// vault/build/assumptions/EZD-909a.md Settled "When it runs"; S11 Permissions "View: View projects"): a member asks
// for the change list of a pair of versions (Compared, then Current) through public.request_reference_diff, which
// answers a queued or ready pair as it is and queues a new or failed pair with one diff job. A queued job starts a run
// after the response (kickJobRunner, as enqueueJob does).
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../db/database.types';
import { kickJobRunner } from '../jobs/kick';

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
