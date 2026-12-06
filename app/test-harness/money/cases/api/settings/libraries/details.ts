// EZD-2074: the money-scan cases of api/settings/libraries/details/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { harnessSql } from '../../../../../rls/fixtures';
import { API, field, get, type MoneyCaseEntry, sendJson } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 800,
    file: `${API}settings/libraries/details/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/settings/libraries/details/route'),
    request: get('/api/settings/libraries/details'),
    expectStatus: 200,
    note: 'EZD-817: the company detail library; 200 { details } (no money)',
  },
  {
    order: 810,
    file: `${API}settings/libraries/details/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/settings/libraries/details/route'),
    request: async (env) => {
      const [row] = await harnessSql()<{ id: string }[]>`
        insert into public.detail (tenant_id, title, scale, data)
        values (${env.tenantId}::uuid, 'Shower curb', 'full', '{"title":"Shower curb"}'::jsonb)
        returning id`;
      return sendJson('POST', '/api/settings/libraries/details', { duplicateOf: row.id })();
    },
    expectStatus: 201,
    after: (body, env) => env.created.set('libraryDetailId', field(body, 'detail', 'id')),
  },
];
