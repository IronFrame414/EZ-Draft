// EZD-1104a: the money-scan case of api/worker/claim/route.ts. It answers the local render worker program, never a
// member, and no worker route answers a dollar figure (a worker render is $0.00 and its cost is never sent).
// `order` is the run position across all case files (cases/index.ts sorts by it). Test-only.
import { API, BASE, type MoneyCaseEntry } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2412,
    file: `${API}worker/claim/route.ts`,
    method: 'POST',
    load: () => import('../../../../../src/app/api/worker/claim/route'),
    request: async () => ({
      request: new Request(`${BASE}/api/worker/claim`, { method: 'POST', body: '{}' }),
    }),
    expectStatus: 401,
    note: 'EZD-1104a: claim without the worker key is refused',
  },
];
