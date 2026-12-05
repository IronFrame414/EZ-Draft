// EZD-1608 (S09 Controls "Refresh prices | ... User accepts or rejects each change | Updates the project snapshot only
// after acceptance"; Events emitted "catalog_price.refreshed (new)"; AC-EZD-1608-1 "The snapshot changes only after the
// user accepts the change"; vault/build/assumptions/EZD-1608.md Settled "Pending results and Accept / Reject", "Who sees
// what in the change list", "catalog_price.refreshed payload"): Accept or Reject one pending price check.
// PATCH JSON `{ decision: 'accept' | 'reject' }`: 401, 403 without Edit catalog, 404 price_check_not_found for a
// malformed id, 400 invalid_input, 403 without View projects / 404 project_not_found (out of scope), 404
// price_check_not_found (missing, decided, or a price change the member may not see), 403 permission_denied (a
// discontinued result that also holds a price the member may not see), then 200 `{ snapshot }` (this project's snapshot
// of the item after the decision, money per the member's switches; null when there is none). Accept writes the item's
// new cost (sell recomputed) and this project's snapshot only, or marks the item discontinued, and emits
// catalog_price.refreshed (ids, changed field names and the discontinued flag; never prices). Reject changes nothing.
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../../../server/auth/supabase-server';
import { decidePriceCheck } from '../../../../../../../server/catalog/price-snapshot';
import { reportError } from '../../../../../../../server/errors/report';
import { reportRouteFailure } from '../../../../../../../server/errors/route-failure';
import { emit } from '../../../../../../../server/events';
import { can, requireApiPermission, requirePermission } from '../../../../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/price-snapshots/checks/[checkId]';

type Ctx = { params: Promise<{ id: string; checkId: string }> };

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const bodySchema = z.strictObject({ decision: z.enum(['accept', 'reject']) });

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

export async function PATCH(request: Request, ctx: Ctx): Promise<Response> {
  try {
    const p = await requireApiPermission('edit_catalog');
    if (p instanceof Response) return p;
    const { id, checkId } = await ctx.params;
    if (!z.uuid().safeParse(id).success || !z.uuid().safeParse(checkId).success) {
      return fail(404, 'price_check_not_found');
    }
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
    if (denied) return denied;
    const accept = body.data.decision === 'accept';
    const decided = await decidePriceCheck(createSessionClient(), id, checkId, accept, {
      seeCosts: can(p.ctx, 'see_company_costs'),
      seeSell: can(p.ctx, 'see_sell_prices'),
    });
    if ('refused' in decided) {
      return decided.refused === 'permission_denied'
        ? fail(403, 'permission_denied', 'error.not_authorized')
        : fail(404, 'price_check_not_found');
    }
    if (accept) {
      const fields = [
        ...(decided.priceChanged ? ['unitCost', 'sellPrice'] : []),
        ...(decided.discontinued ? ['discontinued'] : []),
      ];
      try {
        await emit(
          'catalog_price.refreshed',
          { itemId: decided.itemId, projectId: decided.projectId, fields, discontinued: decided.discontinued },
          { tenantId: decided.tenantId, projectId: decided.projectId, actorId: p.session.appUserId },
        );
      } catch {
        await reportError(new Error('catalog_price_refreshed_emit_failed'), { source: 'function', location: ROUTE });
      }
    }
    return Response.json({ snapshot: decided.snapshot }, { status: 200, headers });
  } catch (e) {
    return failure(e);
  }
}
