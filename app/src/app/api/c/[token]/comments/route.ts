// EZD-1204 (S18 Comment, Comment pin, Comment list item "Clients can reply in a thread"; S08b Decision 4; Q-0212;
// Q-0783; 03b rule 11 "Comment and verify endpoints are rate-limited"; 13b R14; AC-EZD-1204-1;
// vault/build/assumptions/EZD-1204.md Settled rows): the signed-out client's comments.
// GET: 200 `{ comments }`, the client pins on the send's renders and sheets and every reply under them (never a staff
//   pin); 404 for an unknown, malformed, revoked, expired or deleted-project link, or a locked company's link.
// POST `{ renderId, x, y, text }` or `{ sheet, x, y, text }` (a pin, x and y fractions 0-1 of the shown image) or
//   `{ parentId, text }` (a reply): 201 `{ id, createdAt, comments }`; 400 for a body not of that shape, text that is
//   not 1 to 1,000 characters, or a render, sheet or thread the link does not show; 404 as GET; 429
//   client_comment_throttled past 20 comments per link in an hour.
// EZD-1216 (Q-0782; AC-EZD-1216-4; vault/build/assumptions/EZD-1216.md Settled "where it is stored"): POST also takes
//   `{ renderId, strokes, text }` or `{ sheet, strokes, text }`, the client's pen markup: 1 to 50 strokes of 1 to 2,000
//   points [x, y] in 0..1, and a note of 0 to 1,000 characters; pinned at the first point of the first stroke. A
//   larger payload (more strokes or points, or a body over 1,700,000 bytes) answers 400.
// Like the page's read each first takes a slot of the client links' per-address throttle (429 past it). Every answer
// is no-store, no-referrer and noindex.
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { clientLinkAllows } from '../../../../../server/errors/client-link-throttle';
import { CLIENT_PAGE_HEADERS } from '../../../../../server/sends/client-page-headers';
import {
  loadClientComments,
  postClientComment,
  type ClientCommentInput,
} from '../../../../../server/sends/client-comments';
import { CLIENT_COMMENT_MAX, strokesValid } from '../../../../../components/client/client-page-model';

export const dynamic = 'force-dynamic';

const ROUTE = '/api/c/[token]/comments';
// EZD-1216: a full markup (50 strokes of 2,000 points at 4 decimals, "[0.1234,0.5678]," = 16 bytes a point) is
// 1,600,000 bytes; the note and keys fit in the rest. Assumptions EZD-1216 "Markup body limit".
const BODY_MAX_BYTES = 1_700_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The limit's refusal has a client message: the shared `error.` messages ride on every office page.
const CLIENT_KEYS: Record<string, string> = { client_comment_throttled: 'client.comments.throttled' };

const fail = (status: number, code: string) =>
  Response.json(
    { error: { code, message_key: CLIENT_KEYS[code] ?? `error.${code}` } },
    { status, headers: CLIENT_PAGE_HEADERS },
  );

const fraction = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;

function parseCommentBody(body: unknown): ClientCommentInput | null {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  const keys = Object.keys(b).sort().join(',');
  if (typeof b.text !== 'string' || b.text.length > CLIENT_COMMENT_MAX * 4) return null;
  const text = b.text.trim();
  if (text.length > CLIENT_COMMENT_MAX) return null;
  if (keys === 'renderId,strokes,text' || keys === 'sheet,strokes,text') {
    if (!strokesValid(b.strokes)) return null;
    if (keys === 'renderId,strokes,text') {
      return typeof b.renderId === 'string' && UUID.test(b.renderId)
        ? { renderId: b.renderId, strokes: b.strokes, text }
        : null;
    }
    return typeof b.sheet === 'string' && b.sheet.length >= 1 && b.sheet.length <= 40
      ? { sheet: b.sheet, strokes: b.strokes, text }
      : null;
  }
  if (text.length < 1) return null;
  if (keys === 'parentId,text') {
    return typeof b.parentId === 'string' && UUID.test(b.parentId) ? { parentId: b.parentId, text } : null;
  }
  if (!fraction(b.x) || !fraction(b.y)) return null;
  if (keys === 'renderId,text,x,y') {
    return typeof b.renderId === 'string' && UUID.test(b.renderId)
      ? { renderId: b.renderId, x: b.x, y: b.y, text }
      : null;
  }
  if (keys === 'sheet,text,x,y') {
    return typeof b.sheet === 'string' && b.sheet.length >= 1 && b.sheet.length <= 40
      ? { sheet: b.sheet, x: b.x, y: b.y, text }
      : null;
  }
  return null;
}

async function failure(e: unknown): Promise<Response> {
  const ended = await endedSessionResponse(e);
  if (ended) return ended;
  await reportRouteFailure(e, ROUTE);
  return fail(500, 'db_unavailable');
}

export async function GET(request: Request, ctx: { params: Promise<{ token: string }> }): Promise<Response> {
  try {
    if (!(await clientLinkAllows(request.headers))) return fail(429, 'too_many_requests');
    const { token } = await ctx.params;
    const r = await loadClientComments(token);
    if (r.status !== 'active') return fail(404, 'share_link_not_found');
    return Response.json({ comments: r.comments }, { status: 200, headers: CLIENT_PAGE_HEADERS });
  } catch (e) {
    return failure(e);
  }
}

export async function POST(request: Request, ctx: { params: Promise<{ token: string }> }): Promise<Response> {
  try {
    if (!(await clientLinkAllows(request.headers))) return fail(429, 'too_many_requests');
    const { token } = await ctx.params;
    let body: unknown;
    try {
      const declared = Number(request.headers.get('content-length') ?? '0');
      if (declared > BODY_MAX_BYTES) return fail(400, 'invalid_input');
      const text = await request.text();
      if (text.length > BODY_MAX_BYTES) return fail(400, 'invalid_input');
      body = JSON.parse(text);
    } catch {
      return fail(400, 'invalid_input');
    }
    const input = parseCommentBody(body);
    if (!input) return fail(400, 'invalid_input');
    const r = await postClientComment(token, input);
    if (r.status === 'not_found') return fail(404, 'share_link_not_found');
    if (r.status === 'invalid') return fail(400, 'invalid_input');
    if (r.status === 'throttled') return fail(429, 'client_comment_throttled');
    const list = await loadClientComments(token);
    return Response.json(
      { id: r.id, createdAt: r.createdAt, comments: list.status === 'active' ? list.comments : [] },
      { status: 201, headers: CLIENT_PAGE_HEADERS },
    );
  } catch (e) {
    return failure(e);
  }
}
