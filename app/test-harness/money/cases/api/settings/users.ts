// EZD-2074: the money-scan cases of api/settings/users/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, type MoneyCaseEntry } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1120,
    file: `${API}settings/users/route.ts`,
    method: 'GET',
    load: () => import('../../../../../src/app/api/settings/users/route'),
    request: get('/api/settings/users'),
    expectStatus: 200,
  },
];
