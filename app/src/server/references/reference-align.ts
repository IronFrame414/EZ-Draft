// EZD-903 (S11 Decisions 2 "Alignment"; S11 Permissions "Upload reference ... : Upload references";
// vault/build/assumptions/EZD-903.md Settled "What two-point align is", "Who may align, lock, undo", "Floor"): saves a
// reference's alignment and floor through set_reference_alignment (security definer; it checks Upload references and
// the project scope again: 42501, P0002, 22023). No edit lock and no undo: the reference is not model data.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '../db/database.types';

export type StoredAlignment = {
  method: 'two_point' | 'one_point';
  offset_x: number;
  offset_y: number;
  rotation_deg: number;
  residual_in: number;
};

export async function setReferenceAlignment(
  client: SupabaseClient<Database>,
  projectId: string,
  referenceId: string,
  alignment: StoredAlignment | null,
  floorId: string | null,
): Promise<
  { ok: true } | { ok: false; code: 'permission_denied' | 'reference_not_found' | 'invalid_input' }
> {
  const { error } = await client.rpc('set_reference_alignment', {
    p_project: projectId,
    p_reference: referenceId,
    p_alignment: alignment as unknown as Json,
    p_floor: floorId as string,
  });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    if (error.code === 'P0002') return { ok: false, code: 'reference_not_found' };
    if (error.code === '22023') return { ok: false, code: 'invalid_input' };
    throw error;
  }
  return { ok: true };
}
