// EZD-2074: the money-scan cases of api/projects/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, type MoneyCaseEntry, sendJson } from '../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1520,
    file: `${API}projects/route.ts`,
    method: 'GET',
    load: () => import('../../../../src/app/api/projects/route'),
    request: get('/api/projects'),
    expectStatus: 200,
    note: 'EZD-117a: one keyset page; items carry id, name, clientName, address, status, openItems (no money)',
  },
  {
    order: 1530,
    file: `${API}projects/route.ts`,
    method: 'POST',
    load: () => import('../../../../src/app/api/projects/route'),
    request: sendJson('POST', '/api/projects', {
      name: 'Money case project',
      address: '1 Main St',
      type: 'kitchen',
      customerId: null,
      scopeOfWork: '',
    }),
    expectStatus: 201,
    note: 'EZD-118: creates one project; 201 { project: { id } } (no money)',
  },
];
