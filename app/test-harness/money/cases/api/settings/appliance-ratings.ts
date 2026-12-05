// EZD-2074: the money-scan cases of api/settings/appliance-ratings/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, type MoneyCaseEntry, sendJson } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1300,
    file: `${API}settings/appliance-ratings/route.ts`,
    method: 'GET',
    load: () => import('../../../../../src/app/api/settings/appliance-ratings/route'),
    request: get('/api/settings/appliance-ratings'),
    expectStatus: 200,
    note: 'EZD-614: the company appliance rating defaults; 200 { rows } (volts and amps, no money)',
  },
  {
    order: 1310,
    file: `${API}settings/appliance-ratings/route.ts`,
    method: 'PUT',
    load: () => import('../../../../../src/app/api/settings/appliance-ratings/route'),
    request: sendJson('PUT', '/api/settings/appliance-ratings', {
      rows: [{ applianceType: 'dishwasher', name: 'Dishwasher', volts: 120, amps: 10 }],
    }),
    expectStatus: 200,
    note: 'EZD-614: save the company appliance rating defaults; 200 { rows } (no money)',
  },
];
