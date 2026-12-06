// EZD-1608 (S09 Controls "Refresh prices | ... 'In this project' collection"; Decision 7 "'Refresh all' on the In this
// project collection"; Permissions "Refresh prices: Edit catalog"; vault/build/assumptions/EZD-1608.md Settled "Refresh
// all"): Refresh all. POST (no body): 401, 403 without Edit catalog, 404 project_not_found (malformed id), 403 without
// View projects / 404 project_not_found (out of scope), then 202 `{ jobs: [{ itemId, jobId }] }`: one catalog.check_price
// job per item in the project with a source link (none: an empty list). The results are listed together as pending
// checks (GET /api/projects/[id]/price-snapshots).
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../../server/auth/supabase-server';
import { startProjectPriceChecks } from '../../../../../../server/catalog/price-snapshot';
import { reportRouteFailure } from '../../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/price-snapshots/refresh';

type Ctx = { params: Promise<{ id: string }> };

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

export async function POST(_request: Request, ctx: Ctx): Promise<Response> {
  try {
    const p = await requireApiPermission('edit_catalog');
    if (p instanceof Response) return p;
    const { id } = await ctx.params;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
    if (denied) return denied;
    const jobs = await startProjectPriceChecks(createSessionClient(), id);
    return Response.json({ jobs }, { status: 202, headers });
  } catch (e) {
    if (e !== null && typeof e === 'object' && (e as { code?: unknown }).code === '42501') {
      const ended = await endedSessionResponse(e);
      return ended ?? fail(403, 'permission_denied', 'error.not_authorized');
    }
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
