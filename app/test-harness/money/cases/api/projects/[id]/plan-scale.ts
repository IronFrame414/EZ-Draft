// EZD-2074: the money-scan cases of api/projects/[id]/plan-scale/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, JSON_HEADERS, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1810,
    file: `${API}projects/[id]/plan-scale/route.ts`,
    method: 'PUT',
    load: () => import('../../../../../../src/app/api/projects/[id]/plan-scale/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/plan-scale`, {
        method: 'PUT',
        headers: JSON_HEADERS,
        body: JSON.stringify({ scale: 0.5 }),
      }),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-219: the plan scale; 200 { scale } (no money)',
  },
];
