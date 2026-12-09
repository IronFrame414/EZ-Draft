// EZD-1104a: the money-scan case of api/worker/exchange/route.ts. It answers the local render worker program, never a
// member, and no worker route answers a dollar figure (a worker render is $0.00 and its cost is never sent).
// `order` is the run position across all case files (cases/index.ts sorts by it). Test-only.
import { API, type MoneyCaseEntry, sendJson } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2410,
    file: `${API}worker/exchange/route.ts`,
    method: 'POST',
    load: () => import('../../../../../src/app/api/worker/exchange/route'),
    request: sendJson('POST', '/api/worker/exchange', {
      token: 'A'.repeat(43),
      name: 'Money scan',
    }),
    expectStatus: 401,
    note: 'EZD-1104a: a token never issued is refused',
  },
];
