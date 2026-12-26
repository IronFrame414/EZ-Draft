// EZD-3135b (2.5D build spec "Selections and materials"; AC-EZD-3135b-2; vault/build/assumptions/EZD-3135b.md): the
// client's surface approvals on a project, for the office Material section. GET: 401, 404 (a malformed id), 403 / 404
// (no View projects, project out of scope), then 200 `{ approvals: [{ objectId, slotKey, selectionId, approvedAt }] }`:
// for each slot, the newest approval across the project's client sends (project_surface_approvals, EZD-3135a). The
// section shows a slot approved only while it still holds the approved selection. No price field. The read is made
// here, not through server/sends/surfaces.ts, so the inspector that calls this route does not take that file's send
// wording (message-usage follows a screen's routes).
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/surface-approvals';

const fail = (status: number, code: string) =>
  Response.json({ error: { code, message_key: `error.${code}` } }, { status, headers });

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
    if (denied) return denied;
    const { data, error } = await createSessionClient().rpc('project_surface_approvals', { p_project: id });
    if (error) throw error;
    if (!Array.isArray(data)) return fail(404, 'project_not_found');
    // Field by field, so nothing but these four fields can leave.
    const approvals = (data as Record<string, unknown>[]).map((r) => ({
      objectId: String(r.objectId),
      slotKey: String(r.slotKey),
      selectionId: String(r.selectionId),
      approvedAt: String(r.approvedAt),
    }));
    return Response.json({ approvals }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
