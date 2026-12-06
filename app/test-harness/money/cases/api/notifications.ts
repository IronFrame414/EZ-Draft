// EZD-2074: the money-scan cases of api/notifications/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, type MoneyCaseEntry } from '../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 110,
    file: `${API}notifications/route.ts`,
    method: 'GET',
    load: () => import('../../../../src/app/api/notifications/route'),
    request: get('/api/notifications'),
    expectStatus: 200,
  },
];
