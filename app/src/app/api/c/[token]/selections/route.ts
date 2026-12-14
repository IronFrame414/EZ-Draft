// EZD-1208 (S18 Selections rows; S18b Choose "Saves the choice ... Not an approval"; AC-EZD-1208-1;
// vault/build/assumptions/EZD-1208.md Settled "selection table"): the signed-out client's choice for one offer of the
// send. POST `{ offerId, choice }`: 400 for a body not of that shape, or an offer or choice not on the send; 404 for an
// unknown, malformed, revoked or expired link, a deleted project or a locked company's link; 409 once the send is
// approved (choices locked); 200 `{ selection: { offerId, choice, chosenAt } }`. Like the page's read it first takes
// a slot of the client links' per-address throttle (429 past it). Every answer is no-store, no-referrer and noindex.
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { clientLinkAllows } from '../../../../../server/errors/client-link-throttle';
import { CLIENT_PAGE_HEADERS } from '../../../../../server/sends/client-page-headers';
import { chooseSelection } from '../../../../../server/sends/selections';

export const dynamic = 'force-dynamic';

const ROUTE = '/api/c/[token]/selections';

const fail = (status: number, code: string) =>
  Response.json({ error: { code, message_key: `error.${code}` } }, { status, headers: CLIENT_PAGE_HEADERS });

function parseBody(body: unknown): { offerId: string; choice: string } | null {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  if (Object.keys(b).some((k) => k !== 'offerId' && k !== 'choice')) return null;
  if (typeof b.offerId !== 'string' || typeof b.choice !== 'string') return null;
  return { offerId: b.offerId, choice: b.choice };
}

export async function POST(request: Request, ctx: { params: Promise<{ token: string }> }): Promise<Response> {
  try {
    if (!(await clientLinkAllows(request.headers))) return fail(429, 'too_many_requests');
    const { token } = await ctx.params;
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return fail(400, 'invalid_input');
    }
    const parsed = parseBody(body);
    if (!parsed) return fail(400, 'invalid_input');
    const r = await chooseSelection(token, parsed.offerId, parsed.choice);
    if (r.status === 'not_found') return fail(404, 'share_link_not_found');
    if (r.status === 'invalid') return fail(400, 'invalid_input');
    if (r.status === 'locked') return fail(409, 'selection_locked');
    return Response.json(
      { selection: { offerId: r.offerId, choice: r.choice, chosenAt: r.chosenAt } },
      { status: 200, headers: CLIENT_PAGE_HEADERS },
    );
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
