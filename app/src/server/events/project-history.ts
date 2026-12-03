// EZD-2036 (Q-0915 decisions 05; AC-EZD-2036-1, -2; 11 rule 9): one page of a project's history, read through
// public.list_project_history (20261203120000_project_history.sql), the one definer function that reads event_log.
// The function takes the company from the token and checks View projects and project scope; any refusal is
// "not found" here, the same for another company's project, a project outside the caller's scope and no project.
// Rows come newest first, 50 a page; the function returns a 51st row when another page follows. The row carries the
// time, the actor's name (null for a system action), the action and the object, never the IP address or the details.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../db/database.types';

export const HISTORY_PAGE_SIZE = 50;
// A page number past this is treated as the first page (a hand-typed address, not a real page).
const MAX_PAGE = 1_000_000;

export type HistoryRow = {
  id: string;
  at: string;
  actorName: string | null;
  action: string;
  objectType: string;
  objectId: string;
};

export type HistoryResult =
  | { ok: true; rows: HistoryRow[]; page: number; hasOlder: boolean }
  | { ok: false; reason: 'not_found' | 'failed' };

/** The `?page=` value as a whole page number from 1; anything else is page 1. */
export function historyPageNumber(raw: string | string[] | undefined): number {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (value === undefined || !/^[1-9][0-9]{0,6}$/.test(value)) return 1;
  const n = Number(value);
  return n > MAX_PAGE ? 1 : n;
}

type RpcRow = {
  id: string;
  at: string;
  actor_name: string | null;
  action: string;
  object_type: string;
  object_id: string;
};

// 42501: no live session or claims; P0002: no View projects, outside project scope or not this company's project.
const NOT_FOUND_CODES = new Set(['42501', 'P0002']);

export async function loadProjectHistory(
  db: SupabaseClient<Database>,
  projectId: string,
  page: number,
): Promise<HistoryResult> {
  const { data, error } = await db.rpc('list_project_history', {
    p_project: projectId,
    p_page: page,
  });
  if (error) {
    return { ok: false, reason: NOT_FOUND_CODES.has(error.code) ? 'not_found' : 'failed' };
  }
  const all = (data ?? []) as RpcRow[];
  const rows = all.slice(0, HISTORY_PAGE_SIZE).map((r) => ({
    id: r.id,
    at: r.at,
    actorName: r.actor_name,
    action: r.action,
    objectType: r.object_type,
    objectId: r.object_id,
  }));
  return { ok: true, rows, page, hasOlder: all.length > HISTORY_PAGE_SIZE };
}
