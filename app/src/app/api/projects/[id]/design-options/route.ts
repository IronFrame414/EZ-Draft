// EZD-1206 (S07 Controls "Option status pill | Shows options state: Draft, Sent (Version N), Approved, Archived";
// assumptions EZD-1206 Settled "Option status Sent with no lock and a frozen version"): what the 3D inspector's pill
// shows for a sent group. Order: 401, 403 (no View projects), 404 (a malformed id or a project out of scope), then
// design_option_send_status under the member's session. 200 `{ sent: [{ groupId, versionNo }] }`: per option group,
// the Version N of the newest client send that carried it. Group ids and numbers only: no cost data.
// EZD-1214: a group a signed approval decided also has `options: [{ optionId, label, status }]` (approved, archived).
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/design-options';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
    if (denied) return denied;
    const { data, error } = await createSessionClient().rpc('design_option_send_status', { p_project: id });
    if (error) throw error;
    if (data === null) return fail(404, 'project_not_found');
    return Response.json({ sent: data }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
