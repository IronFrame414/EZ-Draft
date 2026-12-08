// EZD-1114 (S08b Controls Approve "Step 1: marks the render approved", Mark client-ready "Step 2: the render can appear
// on the share link and selections PDF ... Disabled while a 'Model changed' choice is pending", Reject, Hide from client;
// S08b Permissions "Approve, Reject: Approve renders. Mark client-ready, Hide from client: Mark client-ready"; S08b
// Decision 9; vault/build/assumptions/EZD-1114.md Settled "Status moves").
// POST { action: 'approve' | 'reject' | 'client_ready' | 'hide' } (the action's switch, project scope;
// public.set_render_approval checks it again with the company and the move): 200 { status, approvedAt, approvedBy,
// clientReadyAt, clientReadyBy }; 403 without the action's switch; 404 for a render not in this project; 409
// render_status_move when the render's status does not allow the press, 409 render_model_changed for Mark client-ready
// while the model changed choice is pending. Never stored.
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../../../server/auth/supabase-server';
import { reportRouteFailure } from '../../../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../../../server/permissions';
import {
  APPROVAL_ACTIONS,
  APPROVAL_PERMISSION,
  setRenderApproval,
} from '../../../../../../../server/renders/approval';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/renders/[renderId]/approval';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Ctx = { params: Promise<{ id: string; renderId: string }> };

const bodySchema = z.strictObject({ action: z.enum(APPROVAL_ACTIONS) });

export async function POST(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id, renderId } = await params;
    const p = await requireApiPermission(['approve_renders', 'mark_client_ready']);
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success || !z.uuid().safeParse(renderId).success)
      return fail(404, 'render_not_found', 'error.invalid_input');
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    const denied =
      requirePermission(p.ctx, 'view_projects', { projectId: id }) ??
      requirePermission(p.ctx, APPROVAL_PERMISSION[body.data.action], { projectId: id });
    if (denied) return denied;
    const client = createSessionClient();
    // The render must be this project's (set_render_approval checks company and scope only).
    const { data, error } = await client
      .from('render')
      .select('id')
      .eq('project_id', id)
      .eq('id', renderId)
      .maybeSingle();
    if (error) throw error;
    if (data === null) return fail(404, 'render_not_found', 'error.invalid_input');
    const r = await setRenderApproval(client, renderId, body.data.action);
    if (!r.ok) {
      if (r.code === 'permission_denied') return fail(403, 'permission_denied', 'error.not_authorized');
      if (r.code === 'render_status_move') return fail(409, 'render_status_move', 'error.invalid_input');
      if (r.code === 'render_model_changed') return fail(409, 'render_model_changed', 'error.invalid_input');
      if (r.code === 'invalid_input') return fail(400, 'invalid_input');
      return fail(404, 'render_not_found', 'error.invalid_input');
    }
    return Response.json(
      {
        status: r.status,
        approvedAt: r.approvedAt,
        approvedBy: r.approvedBy,
        clientReadyAt: r.clientReadyAt,
        clientReadyBy: r.clientReadyBy,
      },
      { status: 200, headers },
    );
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
