// EZD-1010 (S07 Controls "Option card ... cost (Base or +$ delta). Cost hidden without See company costs", "Option cost
// detail ... See company costs. Internal only."; S07 Permissions; 13b R2; AC-EZD-1010-2; vault/build/assumptions/
// EZD-1010.md Settled "Cost visibility and editing").
// GET (View projects and See company costs, project scope): 200 { lines: [{ id, optionId, item, qty, unitCost, sort }] }
// for every option of the project, by option then order. Without See company costs 403: no line ever leaves.
// PUT (Edit model, See company costs, project scope, the edit lock): body { optionId, lines: [{ item, qty, unitCost }] }
// replaces that option's lines; 200 { lines } (the project's lines after the write). 409 stale_lock_epoch when the
// viewer does not hold the lock. Never stored (no-store).
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../../server/auth/supabase-server';
import {
  COST_LINES_MAX,
  costLineInputSchema,
  listCostLines,
  setCostLines,
  writableLockEpoch,
} from '../../../../../../server/design-options/cost-lines';
import { reportRouteFailure } from '../../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/design-options/cost-lines';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const putSchema = z
  .object({
    optionId: z.uuid(),
    lines: z.array(costLineInputSchema).max(COST_LINES_MAX),
  })
  .strict();

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied =
      requirePermission(p.ctx, 'view_projects', { projectId: id }) ??
      requirePermission(p.ctx, 'see_company_costs', { projectId: id });
    if (denied) return denied;
    const lines = await listCostLines(createSessionClient(), id);
    return Response.json({ lines }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}

export async function PUT(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('edit_model');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied =
      requirePermission(p.ctx, 'edit_model', { projectId: id }) ??
      requirePermission(p.ctx, 'see_company_costs', { projectId: id });
    if (denied) return denied;
    const body = putSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    const client = createSessionClient();
    const lockEpoch = await writableLockEpoch(client, id, p.session.appUserId);
    const r = await setCostLines(client, {
      projectId: id,
      optionId: body.data.optionId,
      lines: body.data.lines,
      lockEpoch,
    });
    if (!r.ok) {
      if (r.code === 'permission_denied') return fail(403, 'permission_denied', 'error.not_authorized');
      if (r.code === 'stale_lock_epoch') return fail(409, 'stale_lock_epoch');
      if (r.code === 'invalid_input') return fail(400, 'invalid_input');
      return fail(404, 'design_option_not_found');
    }
    return Response.json({ lines: await listCostLines(client, id) }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
