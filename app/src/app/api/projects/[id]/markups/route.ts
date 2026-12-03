// EZD-907 (S11 Markup tools, Permissions "Add clouds, arrows, dims, text: Add markup, plus edit lock. Comments: Add
// markup, no lock needed"; S11 Decision 6; vault/build/assumptions/EZD-907.md Settled "The markup table", "The lock
// rule on the server", "Tool geometry", "Live updates"): a reference's markup.
// GET ?reference=<id> (View projects): 200 { markups, canAdd, canEditModel, me }: every markup of the reference (all
// its versions), oldest first, with its author's name; whether the viewer holds Add markup and Edit model for this
// project; the viewer's app user id (a comment's author may change it).
// POST (Add markup): body { referenceId, kind, geometry, text, lockEpoch }; 201 { id, number }. A cloud, arrow, text
// or dim needs the edit lock at lockEpoch: 409 stale_lock_epoch otherwise. A comment needs no lock.
// Order as the alignment route: 401, 403, 404 for a malformed id, 403 outside the scope, 400, then the definer
// function under the member's session (it checks the switch, scope and lock again). Never stored (no-store).
import { z } from 'zod';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { addMarkup, listMarkups, MARKUP_TEXT_MAX } from '../../../../../server/markup/markup';
import { can, requireApiPermission, requirePermission } from '../../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/markups';

// Reference coordinates, within the alignment's own limit.
const LIMIT = 10_000_000;
const point = z
  .object({
    x: z.number().finite().min(-LIMIT).max(LIMIT),
    y: z.number().finite().min(-LIMIT).max(LIMIT),
  })
  .strict();
const twoPoints = z.object({ from: point, to: point }).strict();
const text = z.string().trim().min(1).max(MARKUP_TEXT_MAX);
const base = {
  referenceId: z.uuid(),
  lockEpoch: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable(),
};
const bodySchema = z.discriminatedUnion('kind', [
  z
    .object({
      ...base,
      kind: z.literal('cloud'),
      geometry: z.object({ a: point, b: point }).strict(),
      text: z.null(),
    })
    .strict(),
  z.object({ ...base, kind: z.literal('arrow'), geometry: twoPoints, text: z.null() }).strict(),
  z
    .object({
      ...base,
      kind: z.literal('dim'),
      geometry: twoPoints.extend({ length: z.number().finite().min(0).max(LIMIT) }).strict(),
      text: z.null(),
    })
    .strict(),
  z
    .object({ ...base, kind: z.literal('text'), geometry: z.object({ at: point }).strict(), text })
    .strict(),
  z
    .object({
      ...base,
      kind: z.literal('comment'),
      geometry: z.object({ at: point }).strict(),
      text,
    })
    .strict(),
]);

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
    if (denied) return denied;
    const refId = new URL(request.url).searchParams.get('reference') ?? '';
    if (!z.uuid().safeParse(refId).success)
      return fail(404, 'reference_not_found', 'error.file_not_found');
    const markups = await listMarkups(createSessionClient(), id, refId);
    if (markups === null) return fail(404, 'reference_not_found', 'error.file_not_found');
    return Response.json(
      {
        markups,
        canAdd: can(p.ctx, 'add_markup', { projectId: id }),
        canEditModel: can(p.ctx, 'edit_model', { projectId: id }),
        me: p.ctx.appUserId,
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

export async function POST(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('add_markup');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'add_markup', { projectId: id });
    if (denied) return denied;

    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return fail(400, 'invalid_input');
    }
    const body = bodySchema.safeParse(raw);
    if (!body.success) return fail(400, 'invalid_input');

    const b = body.data;
    const result = await addMarkup(createSessionClient(), {
      projectId: id,
      referenceId: b.referenceId,
      kind: b.kind,
      geometry: b.geometry,
      text: b.text,
      lockEpoch: b.lockEpoch,
    });
    if (!result.ok) {
      if (result.code === 'stale_lock_epoch') return fail(409, 'stale_lock_epoch');
      if (result.code === 'permission_denied')
        return fail(403, 'permission_denied', 'error.not_authorized');
      if (result.code === 'invalid_input') return fail(400, 'invalid_input');
      return fail(404, 'reference_not_found', 'error.file_not_found');
    }
    return Response.json({ id: result.id, number: result.number }, { status: 201, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
