// EZD-1203 (AC-EZD-1203-1; S18 Render gallery; Q-0700 03 row; 03b rule 11): the signed-out client page's render
// gallery. 200 `{ renders }`: the send's ticked renders that are still client-ready (or their newest client-ready
// version), in code order, with signed links of at most SIGNED_DOWNLOAD_SECONDS (server/sends/client-renders.ts; no
// cost data); 410 the expired answer with the company name only; 404 for an unknown, malformed, revoked or
// deleted-project link, or a locked company's link: none of them gets a link. Every answer is no-store, no-referrer
// and noindex. Like the page's own read it first takes a slot of the client links' per-address throttle (429 past
// it). It reads only.
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { clientLinkAllows } from '../../../../../server/errors/client-link-throttle';
import { CLIENT_PAGE_HEADERS } from '../../../../../server/sends/client-page-headers';
import { loadClientRenders } from '../../../../../server/sends/client-renders';

export const dynamic = 'force-dynamic';

const ROUTE = '/api/c/[token]/renders';

const fail = (status: number, code: string) =>
  Response.json(
    { error: { code, message_key: `error.${code}` } },
    { status, headers: CLIENT_PAGE_HEADERS },
  );

export async function GET(
  request: Request,
  ctx: { params: Promise<{ token: string }> },
): Promise<Response> {
  try {
    if (!(await clientLinkAllows(request.headers))) return fail(429, 'too_many_requests');
    const { token } = await ctx.params;
    const r = await loadClientRenders(token);
    if (r.status === 'expired') {
      return Response.json(
        {
          error: { code: 'share_link_expired', message_key: 'error.share_link_expired' },
          company: r.company,
        },
        { status: 410, headers: CLIENT_PAGE_HEADERS },
      );
    }
    if (r.status === 'not_found') return fail(404, 'share_link_not_found');
    if (r.status === 'unavailable') return fail(404, 'share_link_unavailable');
    return Response.json({ renders: r.renders }, { status: 200, headers: CLIENT_PAGE_HEADERS });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
