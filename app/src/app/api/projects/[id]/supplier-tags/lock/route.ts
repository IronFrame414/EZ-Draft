// EZD-917 (S12 Permissions "Tag, link, Read codes: Add markup, plus edit lock"; EZD-125 edit lock; vault/build/
// assumptions/EZD-917.md "How the Supplier markup screen gets the edit lock"): the Supplier markup screen's edit lock.
// POST (Add markup): body {} takes the lock as the editor's open does (acquire_edit_lock, which needs Edit model):
// 200 { lockEpoch } when the caller holds it, { lockEpoch: null } when another person does or the caller may not take
// it. Body { release: <epoch> } gives it back when the page goes away (reason closed): 200 { released }.
// Order as the markups route: 401, 403, 404 for a malformed id, 403 outside the scope, 400. Never stored (no-store).
import { z } from 'zod';
import { createSessionClient } from '../../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../../server/errors/route-failure';
import { eventLogIp } from '../../../../../../server/events/event-log';
import { requireApiPermission, requirePermission } from '../../../../../../server/permissions';
import { acquireTagLock, releaseTagLock } from '../../../../../../server/supplier-tags/supplier-tags';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/supplier-tags/lock';

const bodySchema = z.strictObject({
  release: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
});

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('add_markup');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'add_markup', { projectId: id });
    if (denied) return denied;
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    const client = createSessionClient();
    const ip = eventLogIp(request.headers);
    if (body.data.release !== undefined) {
      const released = await releaseTagLock(client, id, body.data.release, ip);
      return Response.json({ released }, { status: 200, headers });
    }
    const lockEpoch = await acquireTagLock(client, id, ip);
    return Response.json({ lockEpoch }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
