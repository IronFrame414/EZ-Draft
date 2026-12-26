// EZD-3135b (2.5D build spec "Selections and materials"; AC-EZD-3135b-1, AC-EZD-3135b-3; vault/build/assumptions/
// EZD-3135b.md): the signed-out client page's surfaces card.
// GET: 200 `{ surfaces: [{ objectId, slotKey, room, label, name, kind, swatch, thumb, approvedAt }] }`, the send's
// frozen surfaces with signed image links (server/sends/surface-approval.ts; no price, cost or supplier field); 410 the
// expired answer with the company name only; 404 for an unknown, malformed, revoked or deleted-project link, or a
// locked company's link.
// POST `{ objectId, slotKey }`: the client's approval of one frozen surface (approve_surface, anon): 400 for a body
// not of that shape or a surface not on the send; 404 as GET; 200 `{ approval: { objectId, slotKey, approvedAt } }`.
// Like the page's own read each first takes a slot of the client links' per-address throttle (429 past it). Every
// answer is no-store, no-referrer and noindex.
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { clientLinkAllows } from '../../../../../server/errors/client-link-throttle';
import { CLIENT_PAGE_HEADERS } from '../../../../../server/sends/client-page-headers';
import { approveClientSurface, loadClientSurfaces } from '../../../../../server/sends/surface-approval';

export const dynamic = 'force-dynamic';

const ROUTE = '/api/c/[token]/surfaces';

const fail = (status: number, code: string) =>
  Response.json({ error: { code, message_key: `error.${code}` } }, { status, headers: CLIENT_PAGE_HEADERS });

async function failed(e: unknown): Promise<Response> {
  const ended = await endedSessionResponse(e);
  if (ended) return ended;
  await reportRouteFailure(e, ROUTE);
  return fail(500, 'db_unavailable');
}

export async function GET(request: Request, ctx: { params: Promise<{ token: string }> }): Promise<Response> {
  try {
    if (!(await clientLinkAllows(request.headers))) return fail(429, 'too_many_requests');
    const { token } = await ctx.params;
    const r = await loadClientSurfaces(token);
    if (r.status === 'expired') {
      return Response.json(
        { error: { code: 'share_link_expired', message_key: 'error.share_link_expired' }, company: r.company },
        { status: 410, headers: CLIENT_PAGE_HEADERS },
      );
    }
    if (r.status === 'not_found') return fail(404, 'share_link_not_found');
    if (r.status === 'unavailable') return fail(404, 'share_link_unavailable');
    // Field by field, so nothing but the page's fields can leave.
    const surfaces = r.surfaces.map((s) => ({
      objectId: s.objectId,
      slotKey: s.slotKey,
      room: s.room,
      label: s.label,
      name: s.name,
      kind: s.kind,
      swatch: s.swatch,
      thumb: s.thumb,
      approvedAt: s.approvedAt,
    }));
    return Response.json({ surfaces }, { status: 200, headers: CLIENT_PAGE_HEADERS });
  } catch (e) {
    return failed(e);
  }
}

function parseBody(body: unknown): { objectId: string; slotKey: string } | null {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  if (Object.keys(b).some((k) => k !== 'objectId' && k !== 'slotKey')) return null;
  if (typeof b.objectId !== 'string' || typeof b.slotKey !== 'string') return null;
  return { objectId: b.objectId, slotKey: b.slotKey };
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
    const r = await approveClientSurface(token, parsed.objectId, parsed.slotKey);
    if (r.status === 'not_found') return fail(404, 'share_link_not_found');
    if (r.status === 'invalid') return fail(400, 'invalid_input');
    return Response.json(
      { approval: { objectId: r.objectId, slotKey: r.slotKey, approvedAt: r.approvedAt } },
      { status: 200, headers: CLIENT_PAGE_HEADERS },
    );
  } catch (e) {
    return failed(e);
  }
}
