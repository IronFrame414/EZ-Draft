// EZD-1609: the money-scan cases of api/settings/catalog/route.ts. `order` is the run position across all case files
// (cases/index.ts sorts by it). Test-only.
import { API, get, type MoneyCaseEntry, sendJson } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1320,
    file: `${API}settings/catalog/route.ts`,
    method: 'GET',
    load: () => import('../../../../../src/app/api/settings/catalog/route'),
    request: get('/api/settings/catalog'),
    expectStatus: 200,
    note: 'EZD-1609: the company categories, allowance categories and suppliers with item counts; EZD-1617: markupPct per category only with See sell prices',
  },
  {
    order: 1330,
    file: `${API}settings/catalog/route.ts`,
    method: 'PUT',
    load: () => import('../../../../../src/app/api/settings/catalog/route'),
    request: sendJson('PUT', '/api/settings/catalog', {
      suppliers: [
        { id: null, name: 'Money scan supply', contact: null, phone: null, email: null, leadTimeDays: 14, archived: false },
      ],
    }),
    expectStatus: 200,
    note: 'EZD-1609: save catalog settings (suppliers); 200 { settings } (no money)',
  },
];
