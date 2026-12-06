// EZD-2074: the money-scan cases of api/settings/roles/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { API, get, type MoneyCaseEntry, sendJson } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-107: the custom role routes. POST makes one role with a fresh name; PATCH and DELETE aim at a role id no
  // company has, so the walk changes nothing else (404 role_not_found). No money field in any answer.
  {
    order: 1130,
    file: `${API}settings/roles/route.ts`,
    method: 'GET',
    load: () => import('../../../../../src/app/api/settings/roles/route'),
    request: get('/api/settings/roles'),
    expectStatus: 200,
  },
  {
    order: 1140,
    file: `${API}settings/roles/route.ts`,
    method: 'POST',
    load: () => import('../../../../../src/app/api/settings/roles/route'),
    request: async () =>
      sendJson('POST', '/api/settings/roles', {
        name: `Walk role ${randomUUID()}`,
        grantedKeys: ['view_projects'],
      })(),
    expectStatus: 201,
    note: 'EZD-107: a new custom role (no money)',
  },
];
