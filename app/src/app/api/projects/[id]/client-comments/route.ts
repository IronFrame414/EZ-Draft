// EZD-1204 (04 Header card "N to review" pill: client comments; S18 Data shown "Comments with pin positions and
// replies"; S08b Resolve / delete comment "Author or Edit model"; vault/build/assumptions/EZD-1204.md Settled "Where the
// contractor reads sheet comments", "The review pill"): the office Client comments list, opened from the review list.
// GET (View projects): 200 { comments }, the project's open client pins, newest first: render code or sheet number,
//   pin number, client name, time, text (server/sends/client-comments.ts readOpenClientComments), and canResolve
//   (Edit model on the project: Resolve is hidden without it, as S08b hides controls the member lacks).
// PATCH (View projects; Edit model, checked by public.set_render_comment_resolved): { commentId } resolves the pin
//   and its review item; 200 { comments }. 403 permission_denied for a member without Edit model; 404 for a pin not in
//   this project.
// Never stored (no-store).
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { can, requireApiPermission, requirePermission, type Permitted } from '../../../../../server/permissions';
import { setRenderCommentResolved } from '../../../../../server/renders/comments';
import { readOpenClientComments } from '../../../../../server/sends/client-comments';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/client-comments';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Ctx = { params: Promise<{ id: string }> };

const resolveSchema = z.strictObject({ commentId: z.uuid() });

async function member(id: string): Promise<Permitted | Response> {
  const p = await requireApiPermission('view_projects');
  if (p instanceof Response) return p;
  if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found', 'error.invalid_input');
  const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
  if (denied) return denied;
  return p;
}

async function failure(e: unknown): Promise<Response> {
  const ended = await endedSessionResponse(e);
  if (ended) return ended;
  await reportRouteFailure(e, ROUTE);
  return fail(500, 'db_unavailable');
}

export async function GET(_request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id } = await params;
    const p = await member(id);
    if (p instanceof Response) return p;
    const comments = await readOpenClientComments(createSessionClient(), id);
    const canResolve = can(p.ctx, 'edit_model', { projectId: id });
    return Response.json({ comments, canResolve }, { status: 200, headers });
  } catch (e) {
    return failure(e);
  }
}

export async function PATCH(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id } = await params;
    const p = await member(id);
    if (p instanceof Response) return p;
    const body = resolveSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    const client = createSessionClient();
    const { data, error } = await client
      .from('render_comment')
      .select('id')
      .eq('project_id', id)
      .eq('id', body.data.commentId)
      .eq('kind', 'client')
      .is('parent_id', null)
      .maybeSingle();
    if (error) throw error;
    if (data === null) return fail(404, 'comment_not_found', 'error.invalid_input');
    const r = await setRenderCommentResolved(client, body.data.commentId, true);
    if (!r.ok) {
      if (r.code === 'permission_denied') return fail(403, 'permission_denied', 'error.not_authorized');
      if (r.code === 'invalid_input') return fail(400, 'invalid_input');
      return fail(404, 'comment_not_found', 'error.invalid_input');
    }
    return Response.json(
      { comments: await readOpenClientComments(client, id), canResolve: true },
      { status: 200, headers },
    );
  } catch (e) {
    return failure(e);
  }
}
