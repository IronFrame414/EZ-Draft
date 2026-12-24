// EZD-3038a (decision row 2, Josh 2026-12-19; AC-EZD-3038a-1, -2): the project's Original layout state. The read
// goes through the member's session client (project RLS, scope); the two writes go to the definer functions
// set_original_layout and reopen_original_layout, which check the API gate, Edit model and scope, and freeze the
// layout through the existing version checkpoint (supabase/migrations/20261223200000_original_layout.sql).
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../db/database.types';

type Client = SupabaseClient<Database>;

// The label every Original layout version carries (Josh 2026-12-19: "Original layout").
export const ORIGINAL_LAYOUT_LABEL = 'Original layout';

export type OriginalLayoutState = {
  // The version frozen as the project's Original layout; null until it is first set.
  versionId: string | null;
  // True while a set Original layout is reopened for correction.
  reopened: boolean;
};

export type OriginalLayoutFailure =
  'permission_denied' | 'project_not_found' | 'original_layout_set' | 'original_layout_not_set';

export type OriginalLayoutResult =
  { ok: true; state: OriginalLayoutState } | { ok: false; code: OriginalLayoutFailure };

// Null when the project is not visible to the caller.
export async function readOriginalLayout(
  client: Client,
  projectId: string,
): Promise<OriginalLayoutState | null> {
  const { data, error } = await client
    .from('project')
    .select('original_version_id, original_reopened')
    .eq('id', projectId)
    .maybeSingle();
  if (error) throw error;
  if (data === null) return null;
  return { versionId: data.original_version_id, reopened: data.original_reopened };
}

function stateOf(data: unknown, fn: string): OriginalLayoutState {
  const d = (data ?? {}) as { versionId?: unknown; reopened?: unknown };
  if (typeof d.versionId !== 'string' || typeof d.reopened !== 'boolean')
    throw new Error(`${fn}_unexpected_result`);
  return { versionId: d.versionId, reopened: d.reopened };
}

async function call(
  client: Client,
  fn: 'set_original_layout' | 'reopen_original_layout',
  projectId: string,
): Promise<OriginalLayoutResult> {
  const { data, error } = await client.rpc(fn, { p_project: projectId });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    if (error.code === 'P0002') return { ok: false, code: 'project_not_found' };
    if (error.code === 'P0001' && error.message === 'original_layout_set')
      return { ok: false, code: 'original_layout_set' };
    if (error.code === 'P0001' && error.message === 'original_layout_not_set')
      return { ok: false, code: 'original_layout_not_set' };
    throw error;
  }
  return { ok: true, state: stateOf(data, fn) };
}

// Freezes the working copy as a new version labelled Original layout and makes it the project's original.
export function setOriginalLayout(client: Client, projectId: string) {
  return call(client, 'set_original_layout', projectId);
}

// Reopens the set Original layout so it can be corrected; the pointer stays until it is set again.
export function reopenOriginalLayout(client: Client, projectId: string) {
  return call(client, 'reopen_original_layout', projectId);
}
