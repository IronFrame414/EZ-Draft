// EZD-1112 (S08b Controls "Add comment pin", "Comment pin", "Resolve / delete comment: Author or Edit model"; S08b
// Permissions "Add comment pin: View projects. No edit lock needed"; S08b Decision 8; AC-EZD-1112-1 "A pin added by a
// view-only user saves"; vault/build/assumptions/EZD-1112.md Settled "Pins"). The render's comment pins.
// POST (View projects): { x, y, text } adds an internal pin at fractions 0-1 of the image, by the caller; no edit lock.
//   201 { id, comments }.
// EZD-1204 (Q-0783; S18 Comment list item "Clients can reply in a thread"): POST { parentId, text } replies in a client
//   pin's thread on this render (View projects, no lock; public.reply_render_comment); 201 { id, comments }; 400 when
//   the parent is not a top-level client pin.
// PATCH (View projects; the author or Edit model, checked by public.set_render_comment_resolved): { commentId,
//   resolved } marks it resolved or open; 200 { comments }.
// DELETE (View projects; the author or Edit model): { commentId } deletes it for good; 200 { comments }.
// comments is the render's pins after the change, numbered in creation order, as this member sees them
// (server/renders/comments.ts forViewer). 403 permission_denied for a pin the member may not change; 404 for a render
// or pin not in this project. Never stored (no-store).
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../../../server/auth/supabase-server';
import { reportRouteFailure } from '../../../../../../../server/errors/route-failure';
import {
  can,
  requireApiPermission,
  requirePermission,
  type Permitted,
} from '../../../../../../../server/permissions';
import {
  createRenderComment,
  deleteRenderComment,
  forViewer,
  readRenderComments,
  replyRenderComment,
  setRenderCommentResolved,
  type CommentWriteResult,
} from '../../../../../../../server/renders/comments';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/renders/[renderId]/comments';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Ctx = { params: Promise<{ id: string; renderId: string }> };
type Client = ReturnType<typeof createSessionClient>;

const ids = (id: string, renderId: string): boolean =>
  z.uuid().safeParse(id).success && z.uuid().safeParse(renderId).success;

const fraction = z.number().min(0).max(1);
const addSchema = z.strictObject({
  x: fraction,
  y: fraction,
  text: z.string().trim().min(1).max(4000),
});
const replySchema = z.strictObject({ parentId: z.uuid(), text: z.string().trim().min(1).max(4000) });
const resolveSchema = z.strictObject({ commentId: z.uuid(), resolved: z.boolean() });
const deleteSchema = z.strictObject({ commentId: z.uuid() });

/** View projects on this project; the member's permission context, or the refusal. */
async function member(id: string, renderId: string): Promise<Permitted | Response> {
  const p = await requireApiPermission('view_projects');
  if (p instanceof Response) return p;
  if (!ids(id, renderId)) return fail(404, 'render_not_found', 'error.invalid_input');
  const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
  if (denied) return denied;
  return p;
}

async function renderInProject(client: Client, id: string, renderId: string): Promise<boolean> {
  const { data, error } = await client
    .from('render')
    .select('id')
    .eq('project_id', id)
    .eq('id', renderId)
    .maybeSingle();
  if (error) throw error;
  return data !== null;
}

async function commentOnRender(
  client: Client,
  id: string,
  renderId: string,
  commentId: string,
): Promise<boolean> {
  const { data, error } = await client
    .from('render_comment')
    .select('id')
    .eq('project_id', id)
    .eq('render_id', renderId)
    .eq('id', commentId)
    .maybeSingle();
  if (error) throw error;
  return data !== null;
}

async function listFor(client: Client, p: Permitted, id: string, renderId: string) {
  return forViewer(await readRenderComments(client, renderId), {
    appUserId: p.session.appUserId,
    editModel: can(p.ctx, 'edit_model', { projectId: id }),
  });
}

function refused(
  r: Extract<CommentWriteResult<object>, { ok: false }>,
  notFound: string,
): Response {
  if (r.code === 'permission_denied') return fail(403, 'permission_denied', 'error.not_authorized');
  if (r.code === 'invalid_input') return fail(400, 'invalid_input');
  return fail(404, notFound, 'error.invalid_input');
}

async function failure(e: unknown): Promise<Response> {
  const ended = await endedSessionResponse(e);
  if (ended) return ended;
  await reportRouteFailure(e, ROUTE);
  return fail(500, 'db_unavailable');
}

export async function POST(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id, renderId } = await params;
    const p = await member(id, renderId);
    if (p instanceof Response) return p;
    const raw: unknown = await request.json().catch(() => null);
    const reply = replySchema.safeParse(raw);
    const body = reply.success ? null : addSchema.safeParse(raw);
    if (body !== null && !body.success) return fail(400, 'invalid_input');
    const client = createSessionClient();
    if (!(await renderInProject(client, id, renderId)))
      return fail(404, 'render_not_found', 'error.invalid_input');
    if (reply.success && !(await commentOnRender(client, id, renderId, reply.data.parentId)))
      return fail(404, 'comment_not_found', 'error.invalid_input');
    const r = reply.success
      ? await replyRenderComment(client, reply.data.parentId, reply.data.text)
      : await createRenderComment(client, renderId, body!.data!);
    if (!r.ok) return refused(r, 'render_not_found');
    return Response.json(
      { id: r.id, comments: await listFor(client, p, id, renderId) },
      { status: 201, headers },
    );
  } catch (e) {
    return failure(e);
  }
}

export async function PATCH(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id, renderId } = await params;
    const p = await member(id, renderId);
    if (p instanceof Response) return p;
    const body = resolveSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    const client = createSessionClient();
    if (!(await commentOnRender(client, id, renderId, body.data.commentId))) {
      return fail(404, 'comment_not_found', 'error.invalid_input');
    }
    const r = await setRenderCommentResolved(client, body.data.commentId, body.data.resolved);
    if (!r.ok) return refused(r, 'comment_not_found');
    return Response.json(
      { comments: await listFor(client, p, id, renderId) },
      { status: 200, headers },
    );
  } catch (e) {
    return failure(e);
  }
}

export async function DELETE(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id, renderId } = await params;
    const p = await member(id, renderId);
    if (p instanceof Response) return p;
    const body = deleteSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    const client = createSessionClient();
    if (!(await commentOnRender(client, id, renderId, body.data.commentId))) {
      return fail(404, 'comment_not_found', 'error.invalid_input');
    }
    const r = await deleteRenderComment(client, body.data.commentId);
    if (!r.ok) return refused(r, 'comment_not_found');
    return Response.json(
      { comments: await listFor(client, p, id, renderId) },
      { status: 200, headers },
    );
  } catch (e) {
    return failure(e);
  }
}
