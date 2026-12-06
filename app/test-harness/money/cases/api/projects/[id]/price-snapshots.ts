// EZD-2074: the money-scan cases of api/projects/[id]/price-snapshots/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, type MoneyCaseEntry, priceCheckFor } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 670,
    file: `${API}projects/[id]/price-snapshots/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/price-snapshots/route'),
    request: async (env) => {
      await priceCheckFor(env);
      return { ...(await get(`/api/projects/${env.projectId}/price-snapshots`)()), params: { id: env.projectId } };
    },
    expectStatus: 200,
    note: 'EZD-1608: 200 { snapshots, checks } (unitCost, old/newUnitCost with See company costs; sellPrice, old/newSellPrice with See sell prices)',
  },
];
