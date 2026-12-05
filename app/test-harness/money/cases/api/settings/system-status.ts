// EZD-2074: the money-scan cases of api/settings/system-status/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, type MoneyCaseEntry } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1110,
    file: `${API}settings/system-status/route.ts`,
    method: 'GET',
    load: () => import('../../../../../src/app/api/settings/system-status/route'),
    request: get('/api/settings/system-status?part=jobs&page=1'),
    expectStatus: 200,
    note: 'EZD-135: failed jobs of the last 30 days; 200 StatusPage (no money)',
  },
];
