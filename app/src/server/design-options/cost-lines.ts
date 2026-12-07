// EZD-1010 (S07 Controls "Option cost detail": "Structured lines: option, item, qty, unit cost, total. See company
// costs. Internal only."; "Duplicate option"; 13b R2; vault/build/assumptions/EZD-1010.md Settled "Cost visibility and
// editing", "Duplicate option"): an option's internal cost lines. Reads go through the member's own client (the
// design_option_cost_line select policy: company and project scope); the route returns them only with See company
// costs. Writes go only through set_design_option_cost_lines and copy_design_option_cost_lines
// (20261207120000_design_option_cost_lines.sql), which check the permissions, the scope and the edit lock again.
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Database } from '../db/database.types';

type Db = SupabaseClient<Database>;

export type CostLine = {
  id: string;
  optionId: string;
  item: string;
  qty: number;
  unitCost: number;
  sort: number;
};

export const COST_LINES_MAX = 100;

// Settled "Cost visibility and editing": item 1-200 characters, qty above 0, unit cost 0 or more (the table's checks).
export const costLineInputSchema = z
  .object({
    item: z
      .string()
      .max(200)
      .refine((s) => s.trim().length > 0),
    qty: z.number().positive().lt(1e9),
    unitCost: z.number().min(0).lt(1e10),
  })
  .strict();
export type CostLineInput = z.infer<typeof costLineInputSchema>;

export type CostLineWriteCode = 'permission_denied' | 'not_found' | 'invalid_input' | 'stale_lock_epoch';
type Fail = { ok: false; code: CostLineWriteCode };

function failOf(error: { code?: string }): Fail | null {
  if (error.code === '42501') return { ok: false, code: 'permission_denied' };
  if (error.code === 'P0002') return { ok: false, code: 'not_found' };
  if (error.code === '22023') return { ok: false, code: 'invalid_input' };
  return null;
}

type RpcResult = { data: unknown; error: { code?: string } | null };
type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<RpcResult>;
const rpc = (client: Db): Rpc => client.rpc.bind(client) as unknown as Rpc;

type Row = {
  id: string;
  option_id: string;
  item: string;
  qty: number | string;
  unit_cost: number | string;
  sort: number;
};

/** The project's option cost lines the member's scope reads, by option then sort. */
export async function listCostLines(client: Db, projectId: string): Promise<CostLine[]> {
  const { data, error } = await client
    .from('design_option_cost_line')
    .select('id, option_id, item, qty, unit_cost, sort')
    .eq('project_id', projectId)
    .order('option_id')
    .order('sort')
    .order('created_at');
  if (error) throw error;
  return ((data ?? []) as Row[]).map((r) => ({
    id: r.id,
    optionId: r.option_id,
    item: r.item,
    qty: Number(r.qty),
    unitCost: Number(r.unit_cost),
    sort: r.sort,
  }));
}

/**
 * The edit lock epoch the viewer may write under, read with read_edit_lock (EZD-125): the viewer holds the lock, or
 * nobody ever has (epoch 0), the rule markup_holds_lock applies. Null when someone else holds it or the read fails.
 */
export async function writableLockEpoch(
  client: Db,
  projectId: string,
  appUserId: string,
): Promise<number | null> {
  const { data, error } = await rpc(client)('read_edit_lock', { p_project: projectId });
  if (error || data === null || typeof data !== 'object') return null;
  const r = data as { lock_epoch?: unknown; holder_app_user_id?: unknown };
  const epoch = Number(r.lock_epoch);
  if (!Number.isSafeInteger(epoch) || epoch < 0) return null;
  const holder = typeof r.holder_app_user_id === 'string' ? r.holder_app_user_id : null;
  if (holder !== null ? holder.toLowerCase() === appUserId.toLowerCase() : epoch === 0) return epoch;
  return null;
}

async function write(client: Db, fn: string, args: Record<string, unknown>): Promise<{ ok: true } | Fail> {
  const { data, error } = await rpc(client)(fn, args);
  if (error) {
    const f = failOf(error);
    if (f) return f;
    throw error;
  }
  const r = data as { status?: string };
  if (r.status === 'stale_lock_epoch') return { ok: false, code: 'stale_lock_epoch' };
  if (r.status !== 'ok') throw new Error(`${fn}_unexpected_result`);
  return { ok: true };
}

/** Replaces one option's lines with `lines`, in order (Edit model, See company costs, the edit lock). */
export function setCostLines(
  client: Db,
  input: { projectId: string; optionId: string; lines: CostLineInput[]; lockEpoch: number | null },
): Promise<{ ok: true } | Fail> {
  return write(client, 'set_design_option_cost_lines', {
    p_project: input.projectId,
    p_option: input.optionId,
    p_lines: input.lines,
    p_lock_epoch: input.lockEpoch,
  });
}

/** Duplicate option: copies `from`'s lines to `to` (Edit model, the edit lock). */
export function copyCostLines(
  client: Db,
  input: { projectId: string; from: string; to: string; lockEpoch: number | null },
): Promise<{ ok: true } | Fail> {
  return write(client, 'copy_design_option_cost_lines', {
    p_project: input.projectId,
    p_from: input.from,
    p_to: input.to,
    p_lock_epoch: input.lockEpoch,
  });
}
