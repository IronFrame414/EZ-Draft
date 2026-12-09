// EZD-1215 (03c selection_offer kind finish; S18b Permissions; vault/build/assumptions/EZD-1215.md Settled "Finish
// offers"): the composer's finish offers. A label of 1 to 60 characters and 1 to 4 catalog items of the company or
// this project; no edit lock (not model data). Order for each method: 401, 403 (no Send to client), 404 (a malformed
// id or a project out of scope), 400 (bad JSON or body), then save_finish_offer / delete_finish_offer under the
// member's session (they check the switch, scope and items again).
// POST `{ label, items }` creates: 201 `{ offer }`. PUT `{ offerId, label, items }` changes: 200 `{ offer }`, 404
// offer_not_found. DELETE `{ offerId }`: 200 `{ ok: true }`, 404 offer_not_found. No money in any answer.
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../server/permissions';
import { deleteFinishOffer, saveFinishOffer } from '../../../../../server/sends/composer';
import { FINISH_ITEMS_MAX, FINISH_LABEL_MAX } from '../../../../../lib/sends/composer';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/finish-offers';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const label = z.string().trim().min(1).max(FINISH_LABEL_MAX);
const items = z.array(z.uuid()).min(1).max(FINISH_ITEMS_MAX);
const createSchema = z.object({ label, items }).strict();
const updateSchema = z.object({ offerId: z.uuid(), label, items }).strict();
const deleteSchema = z.object({ offerId: z.uuid() }).strict();

type Ctx = { params: Promise<{ id: string }> };

async function guarded(
  request: Request,
  { params }: Ctx,
  run: (projectId: string, raw: unknown) => Promise<Response>,
): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('send_to_client');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'send_to_client', { projectId: id });
    if (denied) return denied;
    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return fail(400, 'invalid_input');
    }
    return await run(id, raw);
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}

function failure(code: 'permission_denied' | 'project_not_found' | 'offer_not_found' | 'invalid_input'): Response {
  if (code === 'permission_denied') return fail(403, 'permission_denied', 'error.not_authorized');
  if (code === 'invalid_input') return fail(400, 'invalid_input');
  return fail(404, code);
}

export function POST(request: Request, ctx: Ctx): Promise<Response> {
  return guarded(request, ctx, async (projectId, raw) => {
    const body = createSchema.safeParse(raw);
    if (!body.success) return fail(400, 'invalid_input');
    const r = await saveFinishOffer(createSessionClient(), { projectId, offerId: null, ...body.data });
    if (!r.ok) return failure(r.code);
    return Response.json({ offer: r.offer }, { status: 201, headers });
  });
}

export function PUT(request: Request, ctx: Ctx): Promise<Response> {
  return guarded(request, ctx, async (projectId, raw) => {
    const body = updateSchema.safeParse(raw);
    if (!body.success) return fail(400, 'invalid_input');
    const r = await saveFinishOffer(createSessionClient(), { projectId, ...body.data });
    if (!r.ok) return failure(r.code);
    return Response.json({ offer: r.offer }, { status: 200, headers });
  });
}

export function DELETE(request: Request, ctx: Ctx): Promise<Response> {
  return guarded(request, ctx, async (projectId, raw) => {
    const body = deleteSchema.safeParse(raw);
    if (!body.success) return fail(400, 'invalid_input');
    const r = await deleteFinishOffer(createSessionClient(), projectId, body.data.offerId);
    if (!r.ok) return failure(r.code);
    return Response.json({ ok: true }, { status: 200, headers });
  });
}
