// EZD-1618 (Q-0793 "Budgets are typed per project by members with See sell prices"; 13b R2; AC-EZD-1618-1;
// assumptions EZD-1618 Settled "Allowance budgets (Q-0793)"): Project settings › Allowances.
// GET: 401; 403 without See sell prices (no amount is sent) or View projects; 404 project_not_found (malformed id, out
// of scope, or another company's); 200 { categories: [{ id, name, budgetAmount }] } (budgetAmount in dollars, null: no budget).
// PUT { budgets: [{ allowanceCategoryId, budgetAmount }] } (dollars 0..9,999,999,999.99 with at most 2 decimals, or
// null to clear): same order, then 400 invalid_input or category_unavailable; 200 with the GET answer. No edit lock.
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../server/permissions';
import { ALLOWANCE_BUDGET_MAX } from '../../../../../lib/projects/allowance-budgets';
import { loadAllowanceBudgets, saveAllowanceBudgets } from '../../../../../server/projects/allowance-budgets';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/allowance-budgets';

type Ctx = { params: Promise<{ id: string }> };

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const amount = z
  .number()
  .min(0)
  .max(ALLOWANCE_BUDGET_MAX)
  .refine((n) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6);

const Body = z.object({
  budgets: z
    .array(z.object({ allowanceCategoryId: z.uuid(), budgetAmount: amount.nullable() }).strict())
    .max(500)
    .refine((list) => new Set(list.map((b) => b.allowanceCategoryId.toLowerCase())).size === list.length),
}).strict();

async function permitted(ctx: Ctx) {
  const p = await requireApiPermission('see_sell_prices');
  if (p instanceof Response) return p;
  const { id } = await ctx.params;
  const denied = requirePermission(p.ctx, 'view_projects');
  if (denied) return denied;
  if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
  const scoped = requirePermission(p.ctx, 'view_projects', { projectId: id });
  if (scoped) return scoped;
  return { p, id };
}

export async function GET(_request: Request, ctx: Ctx): Promise<Response> {
  try {
    const ok = await permitted(ctx);
    if (ok instanceof Response) return ok;
    const out = await loadAllowanceBudgets(createSessionClient(), ok.id);
    if (out === null) return fail(404, 'project_not_found');
    return Response.json(out, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}

export async function PUT(request: Request, ctx: Ctx): Promise<Response> {
  try {
    const ok = await permitted(ctx);
    if (ok instanceof Response) return ok;
    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return fail(400, 'invalid_input');
    }
    const parsed = Body.safeParse(raw);
    if (!parsed.success) return fail(400, 'invalid_input');
    const client = createSessionClient();
    const saved = await saveAllowanceBudgets(client, ok.id, ok.p.session.appUserId, parsed.data.budgets);
    if (!saved.ok) {
      if (saved.code === 'project_not_found') return fail(404, 'project_not_found');
      return fail(400, 'category_unavailable', 'error.invalid_input');
    }
    const out = await loadAllowanceBudgets(client, ok.id);
    if (out === null) return fail(404, 'project_not_found');
    return Response.json(out, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
