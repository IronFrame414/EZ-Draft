// EZD-1010 (S07 Controls "Duplicate option: Copies selected option into the next free letter. Edit model."; S07
// Permissions "Create, duplicate, edit options ...: Edit model, plus the edit lock"; vault/build/assumptions/
// EZD-1010.md Settled "Duplicate option"): copies the selected option's cost lines to the new option.
// POST (Edit model, project scope, the edit lock): body { from, to }; 200 {} (no cost is answered, so See company costs
// is not needed). 409 stale_lock_epoch when the viewer does not hold the lock; 404 when `from` is not a live option.
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../../../server/auth/supabase-server';
import { copyCostLines, writableLockEpoch } from '../../../../../../../server/design-options/cost-lines';
import { reportRouteFailure } from '../../../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/design-options/cost-lines/copy';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const bodySchema = z.object({ from: z.uuid(), to: z.uuid() }).strict();

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('edit_model');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'edit_model', { projectId: id });
    if (denied) return denied;
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success || body.data.from.toLowerCase() === body.data.to.toLowerCase())
      return fail(400, 'invalid_input');
    const client = createSessionClient();
    const lockEpoch = await writableLockEpoch(client, id, p.session.appUserId);
    const r = await copyCostLines(client, { projectId: id, ...body.data, lockEpoch });
    if (!r.ok) {
      if (r.code === 'permission_denied') return fail(403, 'permission_denied', 'error.not_authorized');
      if (r.code === 'stale_lock_epoch') return fail(409, 'stale_lock_epoch');
      if (r.code === 'invalid_input') return fail(400, 'invalid_input');
      return fail(404, 'design_option_not_found');
    }
    return Response.json({}, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
