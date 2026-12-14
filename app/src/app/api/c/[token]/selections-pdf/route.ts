// EZD-1212 (S18 States "Approved: selections PDF available"; vault/build/assumptions/EZD-1212.md Settled "Who
// downloads, and the Q-0209 box"): the signed-out client's Download selections PDF. GET answers 200
// `{ status: 'ready', url }` (a signed link of at most SIGNED_DOWNLOAD_SECONDS to the send's one PDF) or
// `{ status: 'preparing' }` while the job has not written it yet; 404 for an unknown, malformed, revoked, expired or
// deleted-project link, a locked company's link, or a send that is not approved. No Q-0209 box: the sentence is the
// contractor's. Like the page's own read it first takes a slot of the client links' per-address throttle (429 past
// it). Every answer is no-store, no-referrer and noindex. It reads only.
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { clientLinkAllows } from '../../../../../server/errors/client-link-throttle';
import { CLIENT_PAGE_HEADERS } from '../../../../../server/sends/client-page-headers';
import { clientSelectionsPdfLink } from '../../../../../server/sends/selections-pdf-file';

export const dynamic = 'force-dynamic';

const ROUTE = '/api/c/[token]/selections-pdf';

const fail = (status: number, code: string) =>
  Response.json({ error: { code, message_key: `error.${code}` } }, { status, headers: CLIENT_PAGE_HEADERS });

export async function GET(request: Request, ctx: { params: Promise<{ token: string }> }): Promise<Response> {
  try {
    if (!(await clientLinkAllows(request.headers))) return fail(429, 'too_many_requests');
    const { token } = await ctx.params;
    const r = await clientSelectionsPdfLink(token);
    if (r.status === 'not_found') return fail(404, 'share_link_not_found');
    return Response.json(r.status === 'ready' ? { status: 'ready', url: r.url } : { status: r.status }, {
      status: 200,
      headers: CLIENT_PAGE_HEADERS,
    });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
