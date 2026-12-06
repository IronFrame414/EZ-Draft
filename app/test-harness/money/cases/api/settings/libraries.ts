// EZD-2074: the money-scan cases of api/settings/libraries/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, field, get, type MoneyCaseEntry, sendJson } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-131: the Settings > Libraries routes. POST adds one abbreviation; PATCH edits it and DELETE removes it.
  {
    order: 750,
    file: `${API}settings/libraries/route.ts`,
    method: 'GET',
    load: () => import('../../../../../src/app/api/settings/libraries/route'),
    request: get('/api/settings/libraries?kind=abbreviation'),
    expectStatus: 200,
    note: 'EZD-131: one tab of library items; 200 { items } (no money)',
  },
  {
    order: 760,
    file: `${API}settings/libraries/route.ts`,
    method: 'POST',
    load: () => import('../../../../../src/app/api/settings/libraries/route'),
    request: sendJson('POST', '/api/settings/libraries', {
      kind: 'abbreviation',
      name: 'GFCI',
      meaning: 'Ground-fault circuit interrupter',
    }),
    expectStatus: 201,
    after: (body, env) => env.created.set('libraryItemId', field(body, 'item', 'id')),
  },
];
