// EZD-1618: the money-scan cases of api/projects/[id]/allowance-budgets/route.ts. `order` is the run position across
// all case files (cases/index.ts sorts by it). The budget amount is a See sell prices value: a member without it gets
// 403 and no body. Test-only.
import { adminDb } from '../../../../../rls/fixtures';
import { API, get, type MoneyCaseEntry, sendJson } from '../../../../route-cases';

const SEE_SELL = { permission: 'see_sell_prices', status: 403 };

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2430,
    file: `${API}projects/[id]/allowance-budgets/route.ts`,
    method: 'PUT',
    load: () => import('../../../../../../src/app/api/projects/[id]/allowance-budgets/route'),
    request: async (env) => {
      const db = adminDb();
      const found = await db
        .from('allowance_category')
        .select('id')
        .eq('tenant_id', env.tenantId)
        .eq('name', 'Money scan tile')
        .maybeSingle();
      if (found.error) throw found.error;
      const made =
        found.data ??
        (await db.from('allowance_category').insert({ tenant_id: env.tenantId, name: 'Money scan tile' }).select('id').single()).data;
      if (!made) throw new Error('money case: no allowance category');
      const data = made;
      const body = { budgets: [{ allowanceCategoryId: data.id, budgetAmount: 3000 }] };
      return {
        ...(await sendJson('PUT', `/api/projects/${env.projectId}/allowance-budgets`, body)()),
        params: { id: env.projectId },
      };
    },
    expectStatus: 200,
    expectStatusWithout: SEE_SELL,
    note: 'EZD-1618: 200 { categories: [{ id, name, budgetAmount }] } with See sell prices; 403 without',
  },
  {
    order: 2431,
    file: `${API}projects/[id]/allowance-budgets/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/allowance-budgets/route'),
    request: async (env) => ({
      ...(await get(`/api/projects/${env.projectId}/allowance-budgets`)()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    expectStatusWithout: SEE_SELL,
    note: 'EZD-1618: 200 { categories } with budgetAmount and See sell prices; 403 without',
  },
];
