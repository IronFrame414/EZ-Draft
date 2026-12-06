// EZD-2074: the money-scan cases of api/projects/[id]/lock/respond/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, JSON_HEADERS, type MoneyCaseEntry } from '../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2060,
    file: `${API}projects/[id]/lock/respond/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../src/app/api/projects/[id]/lock/respond/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/lock/respond`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({
          requestId: '00000000-0000-4000-8000-000000000000',
          response: 'keep',
        }),
      }),
      params: { id: env.projectId },
    }),
    expectStatus: 409,
    note: 'EZD-125: Keep for a request that is not pending; 409 request_not_pending (no money)',
  },
];
