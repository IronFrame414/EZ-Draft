// EZD-1210 (S18 Signature card "Verify email input + Verify", Validation; R24 #32; 03b rule 11; AC-EZD-1210-1;
// vault/build/assumptions/EZD-1210.md Settled "Email check", "Verified state"): the signed-out client's email check.
// POST `{ email }`: 400 for a body not of that shape; 404 for an unknown, malformed, revoked or expired link, a
// deleted project or a locked company's link; 403 client_email_mismatch for a wrong email (the spec text, never a
// hint of the stored email); 429 client_verify_throttled past five wrong tries in an hour from this address; 200
// `{ verified: { maskedEmail, name } }` on a match. Like the page's read it first takes a slot of the client links'
// per-address throttle (429 past it). Every answer is no-store, no-referrer and noindex.
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { clientLinkAllows, clientLinkKey } from '../../../../../server/errors/client-link-throttle';
import { CLIENT_PAGE_HEADERS } from '../../../../../server/sends/client-page-headers';
import { MAX_EMAIL, verifyClientEmail } from '../../../../../server/sends/client-verify';

export const dynamic = 'force-dynamic';

const ROUTE = '/api/c/[token]/verify-email';

const fail = (status: number, code: string) =>
  Response.json({ error: { code, message_key: `error.${code}` } }, { status, headers: CLIENT_PAGE_HEADERS });

function parseBody(body: unknown): { email: string } | null {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  if (Object.keys(b).some((k) => k !== 'email')) return null;
  if (typeof b.email !== 'string' || b.email.trim() === '' || b.email.length > MAX_EMAIL) return null;
  return { email: b.email };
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
    // EZD-2101: wrong emails are counted for this link and this address together.
    const r = await verifyClientEmail(token, parsed.email, { ipKey: clientLinkKey(request.headers) });
    if (r.status === 'not_found') return fail(404, 'share_link_not_found');
    if (r.status === 'mismatch') return fail(403, 'client_email_mismatch');
    if (r.status === 'throttled') return fail(429, 'client_verify_throttled');
    return Response.json(
      { verified: { maskedEmail: r.maskedEmail, name: r.name } },
      { status: 200, headers: CLIENT_PAGE_HEADERS },
    );
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
