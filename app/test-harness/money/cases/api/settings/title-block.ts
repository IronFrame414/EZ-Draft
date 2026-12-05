// EZD-2074: the money-scan cases of api/settings/title-block/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, type MoneyCaseEntry, sendJson } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1320,
    file: `${API}settings/title-block/route.ts`,
    method: 'GET',
    load: () => import('../../../../../src/app/api/settings/title-block/route'),
    request: get('/api/settings/title-block'),
    expectStatus: 200,
    note: 'EZD-709: the company title block; 200 { config, company, codeEdition } (no money)',
  },
  {
    order: 1330,
    file: `${API}settings/title-block/route.ts`,
    method: 'PATCH',
    load: () => import('../../../../../src/app/api/settings/title-block/route'),
    request: sendJson('PATCH', '/api/settings/title-block', { showCompany: false }),
    expectStatus: 200,
    note: 'EZD-709: save the company-block switch; 200 { showCompany } (no money)',
  },
];
