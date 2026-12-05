// EZD-2074: the money-scan cases of api/settings/billing/portal/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, type MoneyCaseEntry, sendJson } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1400,
    file: `${API}settings/billing/portal/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/settings/billing/portal/route'),
    request: sendJson('POST', '/api/settings/billing/portal', {}),
    expectStatus: 404,
    note: 'EZD-1711: billing off in tests; answers only a Stripe URL',
  },
];
