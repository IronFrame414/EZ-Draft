// EZD-907 (S11 Tool: Pick; vault/build/assumptions/EZD-907.md Settled "Delete and edit"): one markup.
// DELETE body { lockEpoch } (View projects here; the function decides): a cloud, arrow, text or dim needs Add markup
// and the edit lock at lockEpoch (409 stale_lock_epoch otherwise); a comment is deleted by its author or anyone with
// Edit model, with no lock. Hard delete. 200 {}.
// PATCH body { text } (View projects here; the function decides): a comment's text, by its author or Edit model, no
// lock. 200 {}.
// Order: 401, 403, 404 for a malformed id, 403 outside the scope, 400, then the definer function (403 when it refuses,
// 404 for a markup not found). Never stored (no-store).
import { z } from 'zod';
import { createSessionClient } from '../../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../../server/errors/route-failure';
import {
  deleteMarkup,
  editMarkupComment,
  MARKUP_TEXT_MAX,
  type MarkupWriteCode,
} from '../../../../../../server/markup/markup';
import { requireApiPermission, requirePermission } from '../../../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/markups/[markupId]';

const deleteSchema = z
  .object({ lockEpoch: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable() })
  .strict();
const patchSchema = z.object({ text: z.string().trim().min(1).max(MARKUP_TEXT_MAX) }).strict();

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const failOf = (code: MarkupWriteCode) => {
  if (code === 'stale_lock_epoch') return fail(409, 'stale_lock_epoch');
  if (code === 'permission_denied') return fail(403, 'permission_denied', 'error.not_authorized');
  if (code === 'invalid_input') return fail(400, 'invalid_input');
  return fail(404, 'markup_not_found', 'error.not_found');
};

type Ctx = { params: Promise<{ id: string; markupId: string }> };

async function gate(
  request: Request,
  params: Ctx['params'],
): Promise<Response | { id: string; markupId: string; raw: unknown }> {
  const { id, markupId } = await params;
  const p = await requireApiPermission('view_projects');
  if (p instanceof Response) return p;
  if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
  if (!z.uuid().safeParse(markupId).success)
    return fail(404, 'markup_not_found', 'error.not_found');
  const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
  if (denied) return denied;
  try {
    return { id, markupId, raw: await request.json() };
  } catch {
    return fail(400, 'invalid_input');
  }
}

export async function DELETE(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const g = await gate(request, params);
    if (g instanceof Response) return g;
    const body = deleteSchema.safeParse(g.raw);
    if (!body.success) return fail(400, 'invalid_input');
    const r = await deleteMarkup(createSessionClient(), {
      projectId: g.id,
      markupId: g.markupId,
      lockEpoch: body.data.lockEpoch,
    });
    if (!r.ok) return failOf(r.code);
    return Response.json({}, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}

export async function PATCH(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const g = await gate(request, params);
    if (g instanceof Response) return g;
    const body = patchSchema.safeParse(g.raw);
    if (!body.success) return fail(400, 'invalid_input');
    const r = await editMarkupComment(createSessionClient(), {
      projectId: g.id,
      markupId: g.markupId,
      text: body.data.text,
    });
    if (!r.ok) return failOf(r.code);
    return Response.json({}, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
