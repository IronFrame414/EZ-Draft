// EZD-714 (S15h Notes; S15c Required notes; AC-EZD-714-1): the notes the project's set prints (the cover sheet,
// EZD-728). Order as the project submittal-profile route: 401, 403, 404 (a malformed id or a project out of
// scope), then the session client. GET (View projects): 200 { general, required }.
// EZD-2176: also `abbreviations`, the company's abbreviations ({ name, meaning } by name), which the symbol key lists
// where the sheet's notes use them.
import { z } from 'zod';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { getCompanyAbbreviations, getSetNotes } from '../../../../../server/libraries/set-notes';
import { requireApiPermission, requirePermission } from '../../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/notes';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
    if (denied) return denied;
    const client = createSessionClient();
    const [notes, abbreviations] = await Promise.all([getSetNotes(client, id), getCompanyAbbreviations(client)]);
    if (notes === null) return fail(404, 'project_not_found');
    return Response.json({ ...notes, abbreviations }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
