// EZD-2074: the money-scan cases of api/monitoring/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, type MoneyCaseEntry } from '../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 170,
    file: `${API}monitoring/route.ts`,
    method: 'POST',
    load: () => import('../../../../src/app/api/monitoring/route'),
    request: async () => ({
      request: new Request(`${BASE}/api/monitoring`, { method: 'POST', body: '' }),
    }),
    expectStatus: 400,
    note: 'an empty body is refused; a body of {} succeeds',
  },
];
