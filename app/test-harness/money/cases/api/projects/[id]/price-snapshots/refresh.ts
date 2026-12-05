// EZD-2074: the money-scan cases of api/projects/[id]/price-snapshots/refresh/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, type MoneyCaseEntry, priceCheckFor } from '../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 680,
    file: `${API}projects/[id]/price-snapshots/refresh/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../src/app/api/projects/[id]/price-snapshots/refresh/route'),
    request: async (env) => {
      await priceCheckFor(env);
      return {
        request: new Request(`${BASE}/api/projects/${env.projectId}/price-snapshots/refresh`, { method: 'POST' }),
        params: { id: env.projectId },
      };
    },
    expectStatus: 202,
    note: 'EZD-1608: 202 { jobs: [{ itemId, jobId }] } (no money)',
  },
];
