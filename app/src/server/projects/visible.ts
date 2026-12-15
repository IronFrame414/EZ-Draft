// EZD-2121 (S01 States "Offline: show cached projects that were opened on this device"; AC-EZD-2121-3): which of the
// given projects the member can still see. The Projects page asks it, once the list is read online, for the projects
// this device keeps for offline use, and forgets the ones it no longer gets back. The session client reads the
// project table, so RLS decides (the claim tenant and the member's scope): another company's project and a project
// outside a listed member's scope come back as none.
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Database } from '../db/database.types';
import { VISIBLE_IDS_MAX } from '../../lib/projects/device-projects-api';

// The `ids` param: comma-separated uuids, 1 to VISIBLE_IDS_MAX, lower-cased and unique; null when malformed.
export function parseVisibleIds(params: URLSearchParams): string[] | null {
  const raw = params.get('ids');
  if (raw === null || raw === '') return null;
  const ids = raw.split(',');
  if (ids.length > VISIBLE_IDS_MAX) return null;
  if (!ids.every((id) => z.uuid().safeParse(id).success)) return null;
  return [...new Set(ids.map((id) => id.toLowerCase()))];
}

export async function visibleProjectIds(
  client: SupabaseClient<Database>,
  ids: readonly string[],
): Promise<string[]> {
  const { data, error } = await client
    .from('project')
    .select('id')
    .in('id', [...ids]);
  if (error) throw error;
  return (data ?? []).map((r) => r.id).sort();
}
