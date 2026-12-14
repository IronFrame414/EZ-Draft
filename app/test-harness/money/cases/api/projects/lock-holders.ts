// EZD-2148: the money-scan case of api/projects/lock-holders/route.ts. `order` is the run position across all case
// files (cases/index.ts sorts by it); it reads no env.created id. Test-only.
import { API, get, type MoneyCaseEntry } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1545,
    file: `${API}projects/lock-holders/route.ts`,
    method: 'GET',
    load: () => import('../../../../../src/app/api/projects/lock-holders/route'),
    request: async (env) => get(`/api/projects/lock-holders?ids=${env.projectId}`)(),
    expectStatus: 200,
    note: 'EZD-2148: lock holder names and initials of the cards on screen (no money)',
  },
];
