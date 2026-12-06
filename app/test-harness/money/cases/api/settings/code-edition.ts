// EZD-2074: the money-scan cases of api/settings/code-edition/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, type MoneyCaseEntry, sendJson } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1280,
    file: `${API}settings/code-edition/route.ts`,
    method: 'GET',
    load: () => import('../../../../../src/app/api/settings/code-edition/route'),
    request: get('/api/settings/code-edition'),
    expectStatus: 200,
    note: 'EZD-613: the company code edition; 200 { edition, optionalLoadCalc, available } (no money)',
  },
  {
    order: 1290,
    file: `${API}settings/code-edition/route.ts`,
    method: 'PATCH',
    load: () => import('../../../../../src/app/api/settings/code-edition/route'),
    request: sendJson('PATCH', '/api/settings/code-edition', { optionalLoadCalc: true }),
    expectStatus: 200,
    note: 'EZD-613: save the company code edition; 200 { edition, optionalLoadCalc, available } (no money)',
  },
];
