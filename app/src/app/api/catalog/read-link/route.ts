// EZD-1603 (S09 Controls "Product page URL: Paste URL; server fetches page; AI extracts fields"; Permissions "Add
// product ... Edit catalog", "Cost: See company costs"; vault/build/assumptions/EZD-1603.md Settled "Where the read
// result goes", "Live updates for the read job"): the Add product link read.
// POST JSON `{ projectId, url }`: 401, 403 without Edit catalog, 400 invalid_input (unreadable body), 403 without View
// projects / 404 project_not_found (out of scope), 400 invalid_url (not an http or https link, a port other than 80 or
// 443, or a user name in it), then 202 `{ jobId }` (follow it on the project channel and at /api/jobs/[id]; its output
// is { readId, filled, elapsedMs }). The address check runs in the job: a refused or blocked page fails the job.
// GET `?id=<readId>`: 401, 403 without Edit catalog, 404 read_not_found (malformed, not the caller's, or gone), then
// 200 `{ read }` with `pageCost` only for See company costs. DELETE `?id=<readId>` (the card closed): same order,
// then 204.
import { z } from 'zod';
import { createSessionClient } from '../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../server/auth/ended-session';
import { discardCatalogRead, readCatalogRead, startCatalogLinkRead } from '../../../../server/catalog/read-link';
import { reportRouteFailure } from '../../../../server/errors/route-failure';
import { PAGE_URL_MAX } from '../../../../server/net/page-reader';
import { can, requireApiPermission, requirePermission } from '../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/catalog/read-link';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const bodySchema = z.strictObject({
  projectId: z.uuid(),
  url: z.string().trim().min(1).max(PAGE_URL_MAX),
});

async function failure(e: unknown): Promise<Response> {
  if (e !== null && typeof e === 'object' && (e as { code?: unknown }).code === '42501') {
    const ended = await endedSessionResponse(e);
    return ended ?? fail(403, 'permission_denied', 'error.not_authorized');
  }
  const ended = await endedSessionResponse(e);
  if (ended) return ended;
  await reportRouteFailure(e, ROUTE);
  return fail(500, 'db_unavailable');
}

function readIdOf(request: Request): string | null {
  const id = new URL(request.url).searchParams.get('id');
  return id !== null && z.uuid().safeParse(id).success ? id : null;
}

export async function POST(request: Request): Promise<Response> {
  try {
    const p = await requireApiPermission('edit_catalog');
    if (p instanceof Response) return p;
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: body.data.projectId });
    if (denied) return denied;
    const started = await startCatalogLinkRead(createSessionClient(), body.data.projectId, body.data.url);
    if ('refused' in started) return fail(400, 'invalid_url');
    return Response.json({ jobId: started.jobId }, { status: 202, headers });
  } catch (e) {
    return failure(e);
  }
}

export async function GET(request: Request): Promise<Response> {
  try {
    const p = await requireApiPermission('edit_catalog');
    if (p instanceof Response) return p;
    const id = readIdOf(request);
    if (id === null) return fail(404, 'read_not_found');
    const read = await readCatalogRead(createSessionClient(), id, {
      seeCosts: can(p.ctx, 'see_company_costs'),
    });
    if (read === null) return fail(404, 'read_not_found');
    return Response.json({ read }, { status: 200, headers });
  } catch (e) {
    return failure(e);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  try {
    const p = await requireApiPermission('edit_catalog');
    if (p instanceof Response) return p;
    const id = readIdOf(request);
    if (id === null) return fail(404, 'read_not_found');
    const gone = await discardCatalogRead(createSessionClient(), id);
    if (!gone) return fail(404, 'read_not_found');
    return new Response(null, { status: 204, headers });
  } catch (e) {
    return failure(e);
  }
}
