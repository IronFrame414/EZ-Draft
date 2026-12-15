// EZD-2121: the money-scan case of api/projects/visible/route.ts. `order` is the run position across all case files
// (cases/index.ts sorts by it); it reads no env.created id. Test-only.
import { API, get, type MoneyCaseEntry } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1546,
    file: `${API}projects/visible/route.ts`,
    method: 'GET',
    load: () => import('../../../../../src/app/api/projects/visible/route'),
    request: async (env) => get(`/api/projects/visible?ids=${env.projectId}`)(),
    expectStatus: 200,
    note: 'EZD-2121: which stored offline projects the member can still see (ids only, no money)',
  },
];
