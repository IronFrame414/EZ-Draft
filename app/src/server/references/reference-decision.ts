// EZD-910 (S11 Keep / Accept; S11 Decisions 1, 5; vault/build/assumptions/EZD-910.md Settled "What the buttons act
// on", "Permission and lock", "Flags after Accept", "Events"): Keep or Accept a reference version through
// public.decide_reference_version (the member's own session, Upload references). Keep sets the version's decision to
// kept and leaves the current version; Accept makes it current (decision accepted) and logs
// reference.version_accepted. Both resolve its review item. Neither writes a model object, a checkpoint, a markup or
// the diff, so the diff's affected items stay flagged.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../db/database.types';

export type ReferenceDecision = 'kept' | 'accepted';

export type DecideReferenceVersionResult =
  | { ok: true }
  | {
      ok: false;
      code: 'permission_denied' | 'reference_not_found' | 'already_current' | 'invalid_input';
    };

export async function decideReferenceVersion(
  client: SupabaseClient<Database>,
  input: { projectId: string; versionId: string; decision: ReferenceDecision },
): Promise<DecideReferenceVersionResult> {
  const { error } = await client.rpc('decide_reference_version', {
    p_project: input.projectId,
    p_version: input.versionId,
    p_decision: input.decision,
  });
  if (!error) return { ok: true };
  if (error.code === '42501') return { ok: false, code: 'permission_denied' };
  if (error.code === 'P0002') return { ok: false, code: 'reference_not_found' };
  if (error.code === '55000') return { ok: false, code: 'already_current' };
  if (error.code === '22023' || error.code === '22P02') return { ok: false, code: 'invalid_input' };
  throw error;
}

/** Whether `versionId` is a version of reference `referenceId` in the project (read under RLS). */
export async function isVersionOf(
  client: SupabaseClient<Database>,
  input: { projectId: string; referenceId: string; versionId: string },
): Promise<boolean> {
  const { data, error } = await client
    .from('reference_drawing')
    .select('id')
    .eq('project_id', input.projectId)
    .eq('reference_id', input.referenceId)
    .eq('id', input.versionId)
    .maybeSingle();
  if (error) throw error;
  return data !== null;
}
