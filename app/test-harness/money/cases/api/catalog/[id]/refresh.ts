// EZD-2074: the money-scan cases of api/catalog/[id]/refresh/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, type MoneyCaseEntry, priceCheckFor, sendJson } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-1608: Refresh prices (one item, and Refresh all) queue check jobs (kick mocked) and answer job ids only; the list
  // answers the snapshots and pending checks with money per switch; Accept answers this project's snapshot after it.
  {
    order: 660,
    file: `${API}catalog/[id]/refresh/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/catalog/[id]/refresh/route'),
    request: async (env) => {
      const { itemId } = await priceCheckFor(env);
      return {
        ...(await sendJson('POST', `/api/catalog/${itemId}/refresh`, { projectId: env.projectId })()),
        params: { id: itemId },
      };
    },
    expectStatus: 202,
    note: 'EZD-1608: 202 { jobId } (no money)',
  },
];
