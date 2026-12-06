// EZD-2074: the money-scan cases of api/projects/counts/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, type MoneyCaseEntry } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1540,
    file: `${API}projects/counts/route.ts`,
    method: 'GET',
    load: () => import('../../../../../src/app/api/projects/counts/route'),
    request: get('/api/projects/counts'),
    expectStatus: 200,
    note: 'EZD-117a: status tab counts only (no money)',
  },
];
