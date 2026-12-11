// EZD-1111 (S08b Permissions "View render, metadata, comments: View projects", "Cost value: See company costs";
// S08b Data shown; S08b Decisions 3, 5; phase-11 EZD-1111 "the 1600 px preview shows first and the full file loads
// only above 100% zoom or on Download"; AC-EZD-1111-2; vault/build/assumptions/EZD-1111.md).
// GET (View projects, project scope): 200 the render as the Render view shows it (server/renders/view.ts): links to the
//   1600 px preview, the Before photo and the model image, never the full file; costUsd only with See company costs
//   and never for a company on credits (EZD-1714).
//   ?file=full: 200 { url } a 900 s link to the full file (zoom above 100%, Download), 404 when it has none.
// PATCH (a Run <tier> renders switch; public.update_render_label checks the render's own tier switch, company and
//   scope): { code?, name? } sets the angle's code (K-01 or K01) and the render's name; 200 { code, name }, 409
//   render_code_taken when another angle holds the code.
//   EZD-1112: comments carry canModerate (author or Edit model) and no user ids (server/renders/comments.ts).
// 404 render_not_found for a render not in this project. Never stored (no-store).
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../../server/auth/supabase-server';
import { reportRouteFailure } from '../../../../../../server/errors/route-failure';
import { can, requireApiPermission, requirePermission } from '../../../../../../server/permissions';
import { forViewer } from '../../../../../../server/renders/comments';
import { loadRenderCredits } from '../../../../../../server/renders/credits';
import { readRenderView, renderFullUrl, updateRenderLabel } from '../../../../../../server/renders/view';
import { StorageError } from '../../../../../../server/storage/objects';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/renders/[renderId]';
const RENDER_KEYS = ['run_fast_renders', 'run_standard_renders', 'run_photoreal_renders'] as const;

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Ctx = { params: Promise<{ id: string; renderId: string }> };

const ids = (id: string, renderId: string): boolean =>
  z.uuid().safeParse(id).success && z.uuid().safeParse(renderId).success;

export async function GET(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id, renderId } = await params;
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    if (!ids(id, renderId)) return fail(404, 'render_not_found', 'error.invalid_input');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
    if (denied) return denied;
    const client = createSessionClient();
    const file = new URL(request.url).searchParams.get('file');
    if (file !== null) {
      if (file !== 'full') return fail(400, 'invalid_input');
      const url = await renderFullUrl(client, id, renderId);
      if (url === null) return fail(404, 'render_not_found', 'error.invalid_input');
      return Response.json({ url }, { status: 200, headers });
    }
    // EZD-1714 (AC-EZD-1714-5): a company on credits (or in its trial) never gets the provider cost, whatever the
    // member's permissions; the credit mode is read with the view, and a failed credit read hides the cost too.
    const seeCosts = can(p.ctx, 'see_company_costs', { projectId: id });
    const [view, credits] = await Promise.all([
      readRenderView(client, id, renderId, { canSeeCosts: seeCosts }),
      seeCosts ? loadRenderCredits(client).catch((): null => null) : null,
    ]);
    if (view === null) return fail(404, 'render_not_found', 'error.invalid_input');
    if (credits?.mode !== 'none') delete view.costUsd;
    // EZD-1112: the pins as this member sees them (resolve and delete for the author or Edit model; no user ids).
    const comments = forViewer(view.comments, {
      appUserId: p.session.appUserId,
      editModel: can(p.ctx, 'edit_model', { projectId: id }),
    });
    return Response.json({ ...view, comments }, { status: 200, headers });
  } catch (e) {
    if (e instanceof StorageError) return fail(503, 'storage_unavailable');
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}

const labelSchema = z
  .strictObject({
    code: z.string().trim().min(1).max(4).optional(),
    name: z.string().trim().min(1).max(80).optional(),
  })
  .refine((b) => b.code !== undefined || b.name !== undefined);

export async function PATCH(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id, renderId } = await params;
    const p = await requireApiPermission(RENDER_KEYS);
    if (p instanceof Response) return p;
    if (!ids(id, renderId)) return fail(404, 'render_not_found', 'error.invalid_input');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
    if (denied) return denied;
    const body = labelSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    const client = createSessionClient();
    // The render must be this project's (update_render_label checks company and scope only).
    const { data, error } = await client
      .from('render')
      .select('id')
      .eq('project_id', id)
      .eq('id', renderId)
      .maybeSingle();
    if (error) throw error;
    if (data === null) return fail(404, 'render_not_found', 'error.invalid_input');
    const r = await updateRenderLabel(client, renderId, {
      ...(body.data.code === undefined ? {} : { code: body.data.code }),
      ...(body.data.name === undefined ? {} : { name: body.data.name }),
    });
    if (!r.ok) {
      if (r.code === 'permission_denied') return fail(403, 'permission_denied', 'error.not_authorized');
      if (r.code === 'render_code_taken') return fail(409, 'render_code_taken', 'error.invalid_input');
      if (r.code === 'invalid_input') return fail(400, 'invalid_input');
      return fail(404, 'render_not_found', 'error.invalid_input');
    }
    return Response.json({ code: r.code, name: r.name }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
