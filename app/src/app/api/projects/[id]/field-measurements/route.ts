// EZD-1413 (S21 Field measurements review; Permissions "View the list: View projects. Approve or reject: Approve field
// measurements, plus edit lock ... Controls the user lacks are hidden"): GET the screen's read. Order: 401, 403 (no View
// projects), 404 (a malformed id or a project out of scope), then 200 { tolerance, measurements, sentRooms, canDecide }
// (canDecide: the caller holds Approve field measurements for this project). Never stored (no-store).
import { z } from 'zod';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { readFieldMeasurements } from '../../../../../server/field-measurements/review';
import { can, requireApiPermission, requirePermission } from '../../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/field-measurements';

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
    const client = createSessionClient();
    const project = await client.from('project').select('id').eq('id', id).maybeSingle();
    if (project.error) throw project.error;
    if (project.data === null) return fail(404, 'project_not_found');
    const view = await readFieldMeasurements(client, id);
    return Response.json(
      { ...view, canDecide: can(p.ctx, 'approve_field_measurements', { projectId: id }) },
      { status: 200, headers },
    );
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
