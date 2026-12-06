// EZD-2074: the money-scan cases of api/notifications/read-all/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, type MoneyCaseEntry } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 130,
    file: `${API}notifications/read-all/route.ts`,
    method: 'POST',
    load: () => import('../../../../../src/app/api/notifications/read-all/route'),
    request: async () => ({
      request: new Request(`${BASE}/api/notifications/read-all`, { method: 'POST' }),
    }),
    expectStatus: 200,
  },
];
