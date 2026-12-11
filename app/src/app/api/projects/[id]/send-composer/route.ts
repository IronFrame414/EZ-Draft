// EZD-1215 (vault/build/assumptions/EZD-1215.md Settled "Where the composer lives", "Money in the send"): the Send
// composer's lists. Order: 401, 403 (no Send to client), 404 (a malformed id or a project out of scope), then
// readComposer under the member's session. 200 `{ composer: { renders, sets, offers } }`: names only, no rate, total,
// cost or sell field.
// EZD-1609: and `allowanceSummary: true` for a member with See sell prices (the Send allowance summary box).
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { can, requireApiPermission, requirePermission } from '../../../../../server/permissions';
import { readComposer } from '../../../../../server/sends/composer';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/send-composer';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('send_to_client');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'send_to_client', { projectId: id });
    if (denied) return denied;
    const composer = await readComposer(createSessionClient(), id);
    if (composer === null) return fail(404, 'project_not_found');
    // EZD-1609 (Settled "Optional allowance summary": the tick box is "shown only to members with See sell prices").
    return Response.json(
      { composer: can(p.ctx, 'see_sell_prices') ? { ...composer, allowanceSummary: true } : composer },
      { status: 200, headers },
    );
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
