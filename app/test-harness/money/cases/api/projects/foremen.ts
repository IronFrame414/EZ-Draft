// EZD-2074: the money-scan cases of api/projects/foremen/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, type MoneyCaseEntry } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1220,
    file: `${API}projects/foremen/route.ts`,
    method: 'GET',
    load: () => import('../../../../../src/app/api/projects/foremen/route'),
    request: get('/api/projects/foremen'),
    expectStatus: 200,
    note: 'EZD-129: member id, name, email and scope only (no money)',
  },
];
