// EZD-1115 (S08b Controls "Model changed choice (not in mockup) | Inspector banner, when the badge is set | Keep as-is /
// Mark outdated / Hide from client until re-rendered, for this render. | Mark client-ready."; vault/build/assumptions/
// EZD-1115.md Settled "Choice per render").
// POST { choice: 'keep' | 'outdated' | 'hide' } (Mark client-ready, project scope; public.set_render_model_change checks
// it again with the company and the render's state): 200 { status, modelChanged }; 403 without Mark client-ready; 404
// for a render not in this project; 409 render_status_move when the render has no pending Model changed choice. Never
// stored.
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../../../server/auth/supabase-server';
import { reportRouteFailure } from '../../../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../../../server/permissions';
import {
  MODEL_CHANGE_CHOICES,
  MODEL_CHANGE_PERMISSION,
  setRenderModelChange,
} from '../../../../../../../server/renders/model-change';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/renders/[renderId]/model-change';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Ctx = { params: Promise<{ id: string; renderId: string }> };

const bodySchema = z.strictObject({ choice: z.enum(MODEL_CHANGE_CHOICES) });

export async function POST(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id, renderId } = await params;
    const p = await requireApiPermission(MODEL_CHANGE_PERMISSION);
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success || !z.uuid().safeParse(renderId).success)
      return fail(404, 'render_not_found', 'error.invalid_input');
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    const denied =
      requirePermission(p.ctx, 'view_projects', { projectId: id }) ??
      requirePermission(p.ctx, MODEL_CHANGE_PERMISSION, { projectId: id });
    if (denied) return denied;
    const client = createSessionClient();
    // The render must be this project's (set_render_model_change checks company and scope only).
    const { data, error } = await client
      .from('render')
      .select('id')
      .eq('project_id', id)
      .eq('id', renderId)
      .maybeSingle();
    if (error) throw error;
    if (data === null) return fail(404, 'render_not_found', 'error.invalid_input');
    const r = await setRenderModelChange(client, renderId, body.data.choice);
    if (!r.ok) {
      if (r.code === 'permission_denied') return fail(403, 'permission_denied', 'error.not_authorized');
      if (r.code === 'render_status_move') return fail(409, 'render_status_move', 'error.invalid_input');
      if (r.code === 'invalid_input') return fail(400, 'invalid_input');
      return fail(404, 'render_not_found', 'error.invalid_input');
    }
    return Response.json({ status: r.status, modelChanged: r.modelChanged }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
