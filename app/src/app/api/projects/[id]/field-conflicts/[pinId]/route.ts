// EZD-1414 (vault/build/assumptions/EZD-1414.md Settled "How a conflict leaves the list": "Mark resolved" (Edit model,
// no lock: not a model edit) sets field_pin status resolved and resolves its review item). POST, no body. Order: 401,
// 403 (no Edit model), 404 (a malformed id, a project out of scope, or a pin that is not one of the project's conflict
// pins), then 200 { status: 'resolved' } (also when another member resolved it first). Never stored (no-store).
import { z } from 'zod';
import { createSessionClient } from '../../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../../server/errors/route-failure';
import { resolveFieldConflict } from '../../../../../../server/field-conflicts/conflicts';
import { requireApiPermission, requirePermission } from '../../../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/field-conflicts/[pinId]';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Ctx = { params: Promise<{ id: string; pinId: string }> };

export async function POST(_request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id, pinId } = await params;
    const p = await requireApiPermission('edit_model');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'edit_model', { projectId: id });
    if (denied) return denied;
    if (!z.uuid().safeParse(pinId).success)
      return fail(404, 'conflict_not_found', 'office.field_conflicts.not_found');
    const r = await resolveFieldConflict(createSessionClient(), id, pinId);
    if (!r.ok) {
      return r.code === 'permission_denied'
        ? fail(403, 'permission_denied', 'error.not_authorized')
        : fail(404, 'conflict_not_found', 'office.field_conflicts.not_found');
    }
    return Response.json({ status: 'resolved' }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
