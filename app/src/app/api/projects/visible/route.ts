// EZD-2121 (S01 States "Offline: show cached projects that were opened on this device"; AC-EZD-2121-3): which of the
// projects this device keeps for offline use the member can still see. Order (as lock-holders): 401, 403 (no View
// projects), 400 for missing or malformed `ids`, then the session client (RLS: the claim tenant and the member's
// scope). The answer is `{ ids: [...] }`, the visible ones only, sorted.
import { createSessionClient } from '../../../../server/auth/supabase-server';
import { reportRouteFailure } from '../../../../server/errors/route-failure';
import { parseVisibleIds, visibleProjectIds } from '../../../../server/projects/visible';
import { requireApiPermission } from '../../../../server/permissions';
import { endedSessionResponse } from '../../../../server/auth/ended-session';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/visible';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

export async function GET(request: Request): Promise<Response> {
  try {
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    const ids = parseVisibleIds(new URL(request.url).searchParams);
    if (ids === null) return fail(400, 'invalid_input');
    const visible = await visibleProjectIds(createSessionClient(), ids);
    return Response.json({ ids: visible }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
