// EZD-1421 (S22 Field tasks Controls "Issue field pack"; Permissions "Issue field pack: Edit field tasks", no edit
// lock; Rules "Needs at least one published task or a sent version"): POST → 200 { issueId, issuedAt, modelVersionId,
// notified }. Order as the publish route: 401, 403, 404 for a malformed id or a project out of scope, then the session
// client; 409 nothing_to_issue when the project has no published task and no sent version; 500.
import { z } from 'zod';
import { createSessionClient } from '../../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../../server/errors/route-failure';
import { requestIp } from '../../../../../../server/events/event-log';
import { issueFieldPack } from '../../../../../../server/field-pack/issue';
import { requireApiPermission, requirePermission } from '../../../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/field-pack/issue';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Ctx = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('edit_field_tasks');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'edit_field_tasks', { projectId: id });
    if (denied) return denied;
    const r = await issueFieldPack(createSessionClient(), id, await requestIp());
    if (!r.ok) {
      if (r.code === 'permission_denied')
        return fail(403, 'permission_denied', 'error.not_authorized');
      if (r.code === 'nothing_to_issue')
        return fail(409, 'nothing_to_issue', 'office.field_tasks.issue_needs');
      return fail(404, 'project_not_found');
    }
    return Response.json(r.value, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
