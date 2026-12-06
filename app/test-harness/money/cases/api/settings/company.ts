// EZD-2074: the money-scan cases of api/settings/company/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, COMPANY, type MoneyCaseEntry, sendJson } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1360,
    file: `${API}settings/company/route.ts`,
    method: 'PATCH',
    load: () => import('../../../../../src/app/api/settings/company/route'),
    request: sendJson('PATCH', '/api/settings/company', COMPANY),
    expectStatus: 200,
  },
];
