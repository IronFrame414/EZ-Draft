// EZD-2074: the money-scan cases of api/settings/billing/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, type MoneyCaseEntry } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-1711: billing is off in this run (no Stripe env), so every billing route is 404 and sends no body; the plan
  // amounts (See company costs only, 13b R2) are checked in app/src/app/api/settings/billing/route.test.ts.
  {
    order: 1380,
    file: `${API}settings/billing/route.ts`,
    method: 'GET',
    load: () => import('../../../../../src/app/api/settings/billing/route'),
    request: get('/api/settings/billing'),
    expectStatus: 404,
    note: 'EZD-1711: billing off in tests; plan dollars only with See company costs',
  },
];
