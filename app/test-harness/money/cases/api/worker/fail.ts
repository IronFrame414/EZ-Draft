// EZD-3143: the money-scan case of api/worker/fail/route.ts. It answers the local render worker program, never a
// member, and no worker route answers a dollar figure (a bundle render is never charged).
// `order` is the run position across all case files (cases/index.ts sorts by it). Test-only.
import { API, BASE, type MoneyCaseEntry } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2543,
    file: `${API}worker/fail/route.ts`,
    method: 'POST',
    load: () => import('../../../../../src/app/api/worker/fail/route'),
    request: async () => ({
      request: new Request(`${BASE}/api/worker/fail`, { method: 'POST', body: '{}' }),
    }),
    expectStatus: 401,
    note: 'EZD-3143: fail without the worker key is refused',
  },
];
