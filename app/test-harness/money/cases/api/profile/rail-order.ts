// EZD-2074: the money-scan cases of api/profile/rail-order/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, type MoneyCaseEntry, sendJson } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-230: the user's own rail tool order.
  {
    order: 70,
    file: `${API}profile/rail-order/route.ts`,
    method: 'GET',
    load: () => import('../../../../../src/app/api/profile/rail-order/route'),
    request: get('/api/profile/rail-order'),
    expectStatus: 200,
  },
  {
    order: 80,
    file: `${API}profile/rail-order/route.ts`,
    method: 'PUT',
    load: () => import('../../../../../src/app/api/profile/rail-order/route'),
    request: sendJson('PUT', '/api/profile/rail-order', { order: ['wall', 'select'] }),
    expectStatus: 200,
  },
];
