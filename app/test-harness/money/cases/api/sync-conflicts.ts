// EZD-2074: the money-scan cases of api/sync-conflicts/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, type MoneyCaseEntry } from '../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-299a section 4 T18 (vault/plans/EZD-299a.md): the sync conflict routes.
  {
    order: 1990,
    file: `${API}sync-conflicts/route.ts`,
    method: 'GET',
    load: () => import('../../../../src/app/api/sync-conflicts/route'),
    request: get('/api/sync-conflicts'),
    expectStatus: 200,
    note: "EZD-299a: the caller's refused changes; 200 { items } (no money)",
  },
];
