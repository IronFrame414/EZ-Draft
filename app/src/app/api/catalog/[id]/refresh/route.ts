// EZD-1608 (S09 Controls "Refresh prices | Item detail ... Re-checks the product source"; Permissions "Refresh prices:
// Edit catalog"; vault/build/assumptions/EZD-1608.md Settled "What Refresh reads and compares", "Who sees what in the
// change list"): Refresh prices on the item detail. POST JSON `{ projectId }`: 401, 403 without Edit catalog, 404
// catalog_item_not_found for a malformed id, 400 invalid_input, 403 without View projects / 404 project_not_found (out of
// scope), 404 catalog_item_not_found (missing, deleted, not visible, or saved to another project), 400 no_source_link
// ("No source link to check."), then 202 `{ jobId }`: one catalog.check_price job on the project. Its result waits as a
// pending check (GET /api/projects/[id]/price-snapshots); nothing changes before the member accepts it.
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { startPriceCheck } from '../../../../../server/catalog/price-snapshot';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/catalog/[id]/refresh';

type Ctx = { params: Promise<{ id: string }> };

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const bodySchema = z.strictObject({ projectId: z.uuid() });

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

export async function POST(request: Request, ctx: Ctx): Promise<Response> {
  try {
    const p = await requireApiPermission('edit_catalog');
    if (p instanceof Response) return p;
    const { id } = await ctx.params;
    if (!z.uuid().safeParse(id).success) return fail(404, 'catalog_item_not_found');
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: body.data.projectId });
    if (denied) return denied;
    const started = await startPriceCheck(createSessionClient(), body.data.projectId, id);
    if ('refused' in started) {
      return started.refused === 'no_source_link' ? fail(400, 'no_source_link') : fail(404, 'catalog_item_not_found');
    }
    return Response.json({ jobId: started.jobId }, { status: 202, headers });
  } catch (e) {
    return failure(e);
  }
}
