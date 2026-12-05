// EZD-2074: the money-scan cases of api/projects/[id]/review/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1950,
    file: `${API}projects/[id]/review/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/review/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/review?list=1`, { method: 'GET' }),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-127: the review count and source groups; 200 { count, groups } (no money)',
  },
];
