// EZD-3130 (2.5D build spec "Selections and materials > Sources": "Supplier links: the image and size are pulled from
// the product page where the page allows it, else entered by hand"; AC-EZD-3130-1..3; vault/build/assumptions/
// EZD-3130.md): the Read button of a selection form's Product link.
// POST JSON `{ url }` (Edit model, project scope, as the selection routes): 401, 403 permission_denied, 404
// project_not_found, 400 invalid_input (unreadable body), 400 invalid_url (not an http or https link, a port other
// than 80 or 443, or a user name in it; refused before any job is queued), then 202 `{ jobId }`: the same ai_read job
// (catalog.read_page) the catalog's Add product link read queues, followed on the project channel and at
// /api/jobs/[id]; its output is { readId, filled, elapsedMs }.
// GET `?id=<readId>`: 401, 403, 404 project_not_found, 404 read_not_found (malformed, not the caller's, of another
// project, or gone), then 200 `{ read: { readId, sourceUrl, name, width, height, imageUrl } }`. Never a price or a
// field confidence, whatever the caller's permissions (server/selections/link-read.ts). Never stored (no-store).
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../../server/auth/supabase-server';
import { reportRouteFailure } from '../../../../../../server/errors/route-failure';
import { PAGE_URL_MAX } from '../../../../../../server/net/page-reader';
import { requireApiPermission, requirePermission } from '../../../../../../server/permissions';
import { startCatalogLinkRead } from '../../../../../../server/catalog/read-link';
import { readSelectionLink } from '../../../../../../server/selections/link-read';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/material-selections/read-link';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const bodySchema = z.strictObject({ url: z.string().trim().min(1).max(PAGE_URL_MAX) });

type Ctx = { params: Promise<{ id: string }> };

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

async function gate(id: string): Promise<Response | null> {
  const p = await requireApiPermission('edit_model');
  if (p instanceof Response) return p;
  if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
  return requirePermission(p.ctx, 'edit_model', { projectId: id });
}

export async function POST(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id } = await params;
    const denied = await gate(id);
    if (denied) return denied;
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    // The same read the catalog's Add product link read queues (server/catalog/read-link.ts).
    const started = await startCatalogLinkRead(createSessionClient(), id, body.data.url);
    if ('refused' in started) return fail(400, 'invalid_url');
    return Response.json({ jobId: started.jobId }, { status: 202, headers });
  } catch (e) {
    return failure(e);
  }
}

export async function GET(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id } = await params;
    const denied = await gate(id);
    if (denied) return denied;
    const readId = new URL(request.url).searchParams.get('id');
    if (readId === null || !z.uuid().safeParse(readId).success) return fail(404, 'read_not_found');
    const read = await readSelectionLink(createSessionClient(), id, readId);
    if (read === null) return fail(404, 'read_not_found');
    return Response.json({ read }, { status: 200, headers });
  } catch (e) {
    return failure(e);
  }
}
