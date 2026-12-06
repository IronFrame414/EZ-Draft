// EZD-2074: the money-scan cases of api/projects/[id]/price-snapshots/checks/[checkId]/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, type MoneyCaseEntry, priceCheckFor, sendJson } from '../../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 690,
    file: `${API}projects/[id]/price-snapshots/checks/[checkId]/route.ts`,
    method: 'PATCH',
    load: () => import('../../../../../../../../src/app/api/projects/[id]/price-snapshots/checks/[checkId]/route'),
    request: async (env) => {
      const { checkId } = await priceCheckFor(env);
      return {
        ...(await sendJson('PATCH', `/api/projects/${env.projectId}/price-snapshots/checks/${checkId}`, {
          decision: 'accept',
        })()),
        params: { id: env.projectId, checkId },
      };
    },
    expectStatus: 200,
    note: 'EZD-1608: 200 { snapshot } (unitCost with See company costs, sellPrice with See sell prices)',
  },
];
