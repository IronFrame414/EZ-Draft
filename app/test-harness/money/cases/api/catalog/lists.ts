// EZD-1609: the money-scan cases of api/catalog/lists/route.ts. `order` is the run position across all case files
// (cases/index.ts sorts by it). Test-only.
import { API, get, type MoneyCaseEntry } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1340,
    file: `${API}catalog/lists/route.ts`,
    method: 'GET',
    load: () => import('../../../../../src/app/api/catalog/lists/route'),
    request: get('/api/catalog/lists'),
    expectStatus: 200,
    note: 'EZD-1609: active supplier names with lead times and allowance category names; no money',
  },
];
