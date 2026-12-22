// EZD-3155 (decision "Spec Q3. Layout import"; ticket states (3) "No AI key", (4) "Cost line"; AC-EZD-3155-2, -4):
// GET what the start of a layout read shows before detection starts: { aiKey: 'set' | 'not_set' } and, only for a
// member with See company costs on the project, costUsd, the estimated cost of one read (worked out on the server,
// server/jobs/ai-purposes/sketch-read-start.ts). Without See company costs the key is left out, not null. Edit model on
// the project is needed, as for starting the import.
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../../server/errors/route-failure';
import { layoutReadStart } from '../../../../../../server/jobs/ai-purposes/sketch-read-start';
import { can, requireApiPermission, requirePermission } from '../../../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/imports/layout-read';

const fail = (status: number, code: string) =>
  Response.json({ error: { code, message_key: `error.${code}` } }, { status, headers });

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('edit_model');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'edit_model', { projectId: id });
    if (denied) return denied;
    const costs = can(p.ctx, 'see_company_costs', { projectId: id });
    return Response.json(layoutReadStart({ costs }), { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
