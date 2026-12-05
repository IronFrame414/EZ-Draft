// EZD-2074: the money-scan cases of api/profile/notifications/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, type MoneyCaseEntry, sendJson, SETTINGS_CHANGED } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 50,
    file: `${API}profile/notifications/route.ts`,
    method: 'GET',
    load: () => import('../../../../../src/app/api/profile/notifications/route'),
    request: get('/api/profile/notifications'),
    expectStatus: 200,
  },
  {
    order: 60,
    file: `${API}profile/notifications/route.ts`,
    method: 'PUT',
    load: () => import('../../../../../src/app/api/profile/notifications/route'),
    request: sendJson('PUT', '/api/profile/notifications', { settings: SETTINGS_CHANGED }),
    expectStatus: 200,
  },
];
