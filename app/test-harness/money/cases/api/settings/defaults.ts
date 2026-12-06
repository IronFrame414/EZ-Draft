// EZD-2074: the money-scan cases of api/settings/defaults/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, type MoneyCaseEntry, sendJson } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1260,
    file: `${API}settings/defaults/route.ts`,
    method: 'GET',
    load: () => import('../../../../../src/app/api/settings/defaults/route'),
    request: get('/api/settings/defaults'),
    expectStatus: 200,
    note: 'EZD-116: the company defaults; 200 { stored, effective } (no money, Q-0697 10)',
  },
  {
    order: 1270,
    file: `${API}settings/defaults/route.ts`,
    method: 'PATCH',
    load: () => import('../../../../../src/app/api/settings/defaults/route'),
    request: sendJson('PATCH', '/api/settings/defaults', { changes: { waste_tile: 10 } }),
    expectStatus: 200,
    note: 'EZD-116: save the company defaults; 200 { stored, effective } (no money, Q-0697 10)',
  },
];
