// EZD-1115 (07 model.saved "A background job compares the changed object ids with each approved or client-ready
// render's visible_object_ids and sets Model changed ... keep / outdated / hide per render"; S08b Controls "Model changed
// choice ... Keep as-is / Mark outdated / Hide from client until re-rendered, for this render. | Mark client-ready.";
// vault/build/assumptions/EZD-1115.md Settled rows; 20261209010000_render_model_change.sql). The save path is never
// touched: the sweep queues one render_check job per project with a save after a render's watermark, and the job
// compares. The choice goes through public.set_render_model_change.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../db/database.types';
import type { RenderStatus } from './renders';

type Client = SupabaseClient<Database>;

export const MODEL_CHANGE_CHOICES = ['keep', 'outdated', 'hide'] as const;
export type ModelChangeChoice = (typeof MODEL_CHANGE_CHOICES)[number];

/** The switch every choice needs (S08b Controls "Model changed choice" permission column). */
export const MODEL_CHANGE_PERMISSION = 'mark_client_ready' as const;

export type SetModelChangeResult =
  | { ok: true; status: RenderStatus; modelChanged: boolean }
  | { ok: false; code: 'permission_denied' | 'render_not_found' | 'render_status_move' | 'invalid_input' };

export async function setRenderModelChange(
  client: Client,
  renderId: string,
  choice: ModelChangeChoice,
): Promise<SetModelChangeResult> {
  const { data, error } = await client.rpc('set_render_model_change', { p_render: renderId, p_choice: choice });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    if (error.code === 'P0002' || error.code === '22P02') return { ok: false, code: 'render_not_found' };
    if (error.code === '22023') {
      if (error.message === 'render_status_move') return { ok: false, code: 'render_status_move' };
      return { ok: false, code: 'invalid_input' };
    }
    throw error;
  }
  const row = (data ?? {}) as { status?: RenderStatus; model_changed?: boolean };
  return { ok: true, status: row.status as RenderStatus, modelChanged: row.model_changed === true };
}

/** The sweep's pass: queues the render_check jobs that are due; answers how many. */
export async function sweepRenderChecksWith(client: Client): Promise<number> {
  const { data, error } = await client.rpc('sweep_render_checks');
  if (error) throw error;
  return Number(data ?? 0);
}

export type RenderCheckResult = { projectId: string };

/** One project's check (the render_check job's run), with the runner's secret-key client. */
export async function runRenderCheckWith(
  client: Client,
  tenantId: string,
  projectId: string,
): Promise<RenderCheckResult> {
  const { data, error } = await client.rpc('run_render_check', { p_tenant: tenantId, p_project: projectId });
  if (error) throw error;
  const row = (data ?? {}) as { project_id?: string };
  return { projectId: String(row.project_id ?? projectId) };
}
