// EZD-1211 (S18 Approve; AC-EZD-1211-1; vault/build/assumptions/EZD-1211.md Settled "Approve conditions",
// "Signature image", "IP and time zone"): the signed-out client's Approve. POST
// `{ email, printedName, signature, timeZone? }` (signature: the pad as a PNG in base64, with or without the
// `data:image/png;base64,` prefix). 400 for a body not of that shape, a printed name that is not 1 to 200 characters,
// or a signature that is not a non-blank PNG of at most 1,000,000 bytes and 2000 px a side; 404 for an unknown,
// malformed, revoked or expired link, a deleted project or a locked company's link; 403 client_email_mismatch for a
// wrong email; 429 client_verify_throttled past five wrong tries in an hour; 409 selection_locked when the send is
// already approved, approval_superseded when a newer version was sent, approval_needs_choice when no selection is
// chosen; 200 `{ approval: { printedName, approvedAt, timeZone, items } }`. Like the page's read it first takes a
// slot of the client links' per-address throttle (429 past it). Every answer is no-store, no-referrer and noindex.
// EZD-1212: after a 200 the job runner is started, so the Selections PDF job the approval queued runs right away.
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { clientLinkAllows, clientLinkKey } from '../../../../../server/errors/client-link-throttle';
import { eventLogIp } from '../../../../../server/events/event-log';
import { kickJobRunner } from '../../../../../server/jobs/kick';
import { approveSend, SIGNATURE_MAX_BYTES } from '../../../../../server/sends/approve';
import { CLIENT_PAGE_HEADERS } from '../../../../../server/sends/client-page-headers';
import { MAX_EMAIL } from '../../../../../server/sends/client-verify';

export const dynamic = 'force-dynamic';

const ROUTE = '/api/c/[token]/approve';
const DATA_PREFIX = 'data:image/png;base64,';
// Base64 holds 3 bytes in 4 characters.
const SIGNATURE_MAX_CHARS = Math.ceil(SIGNATURE_MAX_BYTES / 3) * 4;
// The whole body: the signature plus the short fields.
const BODY_MAX_BYTES = SIGNATURE_MAX_CHARS + 4096;
const KEYS = new Set(['email', 'printedName', 'signature', 'timeZone']);

// The two refusals only this page shows have client messages: the shared `error.` messages ride on every office page.
const CLIENT_KEYS: Record<string, string> = {
  approval_superseded: 'client.approve_superseded',
  approval_needs_choice: 'client.approve_needs_choice',
};

const fail = (status: number, code: string) =>
  Response.json(
    { error: { code, message_key: CLIENT_KEYS[code] ?? `error.${code}` } },
    { status, headers: CLIENT_PAGE_HEADERS },
  );

type Body = { email: string; printedName: string; signature: Uint8Array; timeZone: unknown };

function parseBody(body: unknown): Body | null {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  if (Object.keys(b).some((k) => !KEYS.has(k))) return null;
  if (typeof b.email !== 'string' || b.email.trim() === '' || b.email.length > MAX_EMAIL) return null;
  if (typeof b.printedName !== 'string' || b.printedName.length > 1000) return null;
  if (typeof b.signature !== 'string') return null;
  if (b.timeZone !== undefined && typeof b.timeZone !== 'string') return null;
  const text = b.signature.startsWith(DATA_PREFIX) ? b.signature.slice(DATA_PREFIX.length) : b.signature;
  if (text.length < 1 || text.length > SIGNATURE_MAX_CHARS || !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return null;
  return {
    email: b.email,
    printedName: b.printedName,
    signature: new Uint8Array(Buffer.from(text, 'base64')),
    timeZone: b.timeZone,
  };
}

export async function POST(request: Request, ctx: { params: Promise<{ token: string }> }): Promise<Response> {
  try {
    if (!(await clientLinkAllows(request.headers))) return fail(429, 'too_many_requests');
    const { token } = await ctx.params;
    let body: unknown;
    try {
      const text = await request.text();
      if (text.length > BODY_MAX_BYTES) return fail(400, 'invalid_input');
      body = JSON.parse(text);
    } catch {
      return fail(400, 'invalid_input');
    }
    const parsed = parseBody(body);
    if (!parsed) return fail(400, 'invalid_input');
    // EZD-2101: wrong emails are counted for this link and this address together.
    const r = await approveSend(token, {
      ...parsed,
      ip: eventLogIp(request.headers),
      ipKey: clientLinkKey(request.headers),
    });
    if (r.status === 'not_found') return fail(404, 'share_link_not_found');
    if (r.status === 'invalid') return fail(400, 'invalid_input');
    if (r.status === 'mismatch') return fail(403, 'client_email_mismatch');
    if (r.status === 'throttled') return fail(429, 'client_verify_throttled');
    if (r.status === 'locked') return fail(409, 'selection_locked');
    if (r.status === 'superseded') return fail(409, 'approval_superseded');
    if (r.status === 'no_choice') return fail(409, 'approval_needs_choice');
    // EZD-1212: the approval queued the Selections PDF job (selection_set trigger); start a run after the answer.
    kickJobRunner();
    return Response.json({ approval: r.approval }, { status: 200, headers: CLIENT_PAGE_HEADERS });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
