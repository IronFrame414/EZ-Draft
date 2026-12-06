// EZD-2074: the money-scan cases of api/jobs/sweep/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, type MoneyCaseEntry } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 160,
    file: `${API}jobs/sweep/route.ts`,
    method: 'GET',
    load: () => import('../../../../../src/app/api/jobs/sweep/route'),
    request: get('/api/jobs/sweep'),
    expectStatus: 401,
    note: "sent without an authorization header: the success request would sweep other tests' jobs",
  },
];
