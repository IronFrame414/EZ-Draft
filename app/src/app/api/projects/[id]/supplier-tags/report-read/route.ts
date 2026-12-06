// EZD-922b (S12 States "Loading: progress bar with lines read while reading the order report or codes"; S12 Order
// report import; Q-0323 supplier files are cost files; vault/build/assumptions/EZD-922b.md). GET ?file=<source file
// id> (View projects; See company costs, as the Supplier files panel): 200 { read }, the order report's read state
// (lib/supplier/report-read ReportReadState) from the newest import job that reads it: none, running with the job's
// percent, failed, or done. The read itself starts with POST /api/projects/[id]/imports (Edit model and See company
// costs, EZD-916); the screen follows its job on the project channel and reads this again.
// Order as the read-codes route: 401, 403, 404 for a malformed id, 403 outside the scope, 403 without See company costs,
// then the read under the member's session (the job select policy). Never stored (no-store).
import { z } from 'zod';
import { createSessionClient } from '../../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../../server/permissions';
import { StorageError } from '../../../../../../server/storage';
import { requireSeeCompanyCosts } from '../../../../../../server/storage/source-files';
import { reportReadState } from '../../../../../../server/supplier-tags/supplier-tags';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/supplier-tags/report-read';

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
    const client = createSessionClient();
    try {
      await requireSeeCompanyCosts(client, p.session.appUserId);
    } catch (e) {
      if (e instanceof StorageError && e.code === 'permission_denied') {
        return fail(403, 'permission_denied', 'error.not_authorized');
      }
      throw e;
    }
    const fileId = new URL(request.url).searchParams.get('file') ?? '';
    const read = await reportReadState(client, id, fileId);
    return Response.json({ read }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
