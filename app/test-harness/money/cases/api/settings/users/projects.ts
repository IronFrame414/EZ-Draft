// EZD-2074: the money-scan cases of api/settings/users/projects/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1210,
    file: `${API}settings/users/projects/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/settings/users/projects/route'),
    request: get('/api/settings/users/projects'),
    expectStatus: 200,
    note: 'EZD-129: project id, name and address only (no money)',
  },
];
