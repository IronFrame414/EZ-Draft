// EZD-1114 (S08b Controls Approve, Mark client-ready, Reject, Hide from client; S08b Permissions "Approve, Reject:
// Approve renders. Mark client-ready, Hide from client: Mark client-ready"; S08b Decision 9 "Approval is two steps:
// Approve, then Mark client-ready"; vault/build/assumptions/EZD-1114.md Settled "Status moves"). The Render view's
// approval presses, through public.set_render_approval (20261208233000_render_approval.sql), which checks the caller's
// switch, company, scope and the move.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../db/database.types';
import { requestIp } from '../events/event-log';
import type { RenderStatus } from './renders';

type Client = SupabaseClient<Database>;

export const APPROVAL_ACTIONS = ['approve', 'reject', 'client_ready', 'hide'] as const;
export type ApprovalAction = (typeof APPROVAL_ACTIONS)[number];

/** The switch each press needs (S08b Permissions). */
export const APPROVAL_PERMISSION = {
  approve: 'approve_renders',
  reject: 'approve_renders',
  client_ready: 'mark_client_ready',
  hide: 'mark_client_ready',
} as const satisfies Record<ApprovalAction, string>;

/** Who moved the render through each step, and when (S08b Data shown "Approval status (approved by, client-ready by)"). */
export type RenderApproval = {
  approvedAt: string | null;
  approvedBy: string | null;
  clientReadyAt: string | null;
  clientReadyBy: string | null;
};

export type SetRenderApprovalResult =
  | ({ ok: true; status: RenderStatus } & RenderApproval)
  | {
      ok: false;
      code: 'permission_denied' | 'render_not_found' | 'render_status_move' | 'render_model_changed' | 'invalid_input';
    };

export async function setRenderApproval(
  client: Client,
  renderId: string,
  action: ApprovalAction,
): Promise<SetRenderApprovalResult> {
  const { data, error } = await client.rpc('set_render_approval', {
    p_render: renderId,
    p_action: action,
    // EZD-1706: the event log row carries the request IP.
    p_ip: (await requestIp()) as string,
  });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    if (error.code === 'P0002' || error.code === '22P02') return { ok: false, code: 'render_not_found' };
    if (error.code === '22023') {
      if (error.message === 'render_status_move') return { ok: false, code: 'render_status_move' };
      if (error.message === 'render_model_changed') return { ok: false, code: 'render_model_changed' };
      return { ok: false, code: 'invalid_input' };
    }
    throw error;
  }
  const row = (data ?? {}) as {
    status?: RenderStatus;
    approved_at?: string | null;
    approved_by_name?: string | null;
    client_ready_at?: string | null;
    client_ready_by_name?: string | null;
  };
  return {
    ok: true,
    status: row.status as RenderStatus,
    approvedAt: row.approved_at ?? null,
    approvedBy: row.approved_by_name ?? null,
    clientReadyAt: row.client_ready_at ?? null,
    clientReadyBy: row.client_ready_by_name ?? null,
  };
}
