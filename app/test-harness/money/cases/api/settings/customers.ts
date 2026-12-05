// EZD-2074: the money-scan cases of api/settings/customers/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { ANN, API, field, get, type MoneyCaseEntry, sendJson } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 570,
    file: `${API}settings/customers/route.ts`,
    method: 'GET',
    load: () => import('../../../../../src/app/api/settings/customers/route'),
    request: get('/api/settings/customers'),
    expectStatus: 200,
  },
  {
    order: 580,
    file: `${API}settings/customers/route.ts`,
    method: 'POST',
    load: () => import('../../../../../src/app/api/settings/customers/route'),
    request: sendJson('POST', '/api/settings/customers', ANN),
    expectStatus: 201,
    after: (body, env) => env.created.set('customerId', field(body, 'customer', 'id')),
  },
];
