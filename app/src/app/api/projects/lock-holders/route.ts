// EZD-2148 (Q-0934; S01 States "Locked by another editor"; AC-EZD-2148-2): the lock holders of the cards on the
// Projects page, read again while the page is open so a taken or released lock shows without a reload. Order:
// 401, 403 (no View projects), 400 for missing or malformed `ids`, then the session client (RLS: the claim tenant
// and the viewer's scope; app_user only for members of the caller's company). The answer is
// `{ holders: { [projectId]: { name, initials } } }`, other members' locks only; never an email.
import { createSessionClient } from '../../../../server/auth/supabase-server';
import { reportRouteFailure } from '../../../../server/errors/route-failure';
import { listLockHolders, parseLockHolderIds } from '../../../../server/projects/projects';
import { requireApiPermission } from '../../../../server/permissions';
import { endedSessionResponse } from '../../../../server/auth/ended-session';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/lock-holders';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

export async function GET(request: Request): Promise<Response> {
  try {
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    const ids = parseLockHolderIds(new URL(request.url).searchParams);
    if (ids === null) return fail(400, 'invalid_input');
    const holders = await listLockHolders(createSessionClient(), ids);
    return Response.json({ holders }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
