// EZD-2074: the money-scan cases of api/jobs/[id]/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, made, type MoneyCaseEntry } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 150,
    file: `${API}jobs/[id]/route.ts`,
    method: 'GET',
    load: () => import('../../../../../src/app/api/jobs/[id]/route'),
    request: async (env) => {
      const id = made(env, 'jobId');
      return { request: new Request(`${BASE}/api/jobs/${id}`), params: { id } };
    },
    expectStatus: 200,
  },
];
