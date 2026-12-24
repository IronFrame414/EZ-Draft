// EZD-3038a (decision row 2, Josh 2026-12-19; AC-EZD-3038a-1, -2): the project's Original layout.
// GET answers the state `{ originalLayout: { versionId, reopened } }` (View projects).
// POST `{ action: 'set' | 'reopen' }` (Edit model): set freezes the working copy as a version labelled Original
// layout and makes it the project's original; reopen marks it reopened for correction. Order as the checkpoints
// route: 401, 403, 404 (a malformed id or a project out of scope), 400 (a bad body), then the definer function under
// the member's session (it checks the switch and scope again); 409 when the state refuses the action.
import { z } from 'zod';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../server/permissions';
import {
  readOriginalLayout,
  reopenOriginalLayout,
  setOriginalLayout,
} from '../../../../../server/versions/original-layout';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/original-layout';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const Body = z.object({ action: z.enum(['set', 'reopen']) }).strict();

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
    const state = await readOriginalLayout(createSessionClient(), id);
    if (state === null) return fail(404, 'project_not_found');
    return Response.json({ originalLayout: state }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('edit_model');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'edit_model', { projectId: id });
    if (denied) return denied;
    const body = Body.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');

    const client = createSessionClient();
    const result =
      body.data.action === 'set'
        ? await setOriginalLayout(client, id)
        : await reopenOriginalLayout(client, id);
    if (!result.ok) {
      if (result.code === 'permission_denied')
        return fail(403, 'permission_denied', 'error.not_authorized');
      if (result.code === 'project_not_found') return fail(404, 'project_not_found');
      return fail(409, result.code);
    }
    return Response.json({ originalLayout: result.state }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
