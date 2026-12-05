// EZD-1608 (S09 Controls "Price snapshot indicator | Shows the snapshotted project price and snapshot date"; States
// "Price refresh results pending review"; Permissions "Cost: See company costs. Sell price ...: See sell prices";
// vault/build/assumptions/EZD-1608.md Settled "Who sees what in the change list", "Price snapshot line"): the open
// project's price snapshots and pending price checks.
// GET: 401, 403 without View projects, 404 project_not_found (malformed id, out of scope, or another company's), then 200
// `{ snapshots, checks }`. unitCost and the checks' old/new unit costs only with See company costs; sellPrice and the
// checks' old/new sell prices only with See sell prices; with neither, only discontinued checks are listed.
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { loadPriceSnapshots } from '../../../../../server/catalog/price-snapshot';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { can, requireApiPermission, requirePermission } from '../../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/price-snapshots';

type Ctx = { params: Promise<{ id: string }> };

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

export async function GET(_request: Request, ctx: Ctx): Promise<Response> {
  try {
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    const { id } = await ctx.params;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
    if (denied) return denied;
    const client = createSessionClient();
    // The project read starts with the list (CLAUDE.md rule 11): a project the member cannot see is 404.
    const [project, out] = await Promise.all([
      client.from('project').select('id').eq('id', id).maybeSingle(),
      loadPriceSnapshots(client, id, {
        seeCosts: can(p.ctx, 'see_company_costs'),
        seeSell: can(p.ctx, 'see_sell_prices'),
      }),
    ]);
    if (project.error) throw project.error;
    if (project.data === null) return fail(404, 'project_not_found');
    return Response.json(out, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
