// EZD-2074: the money-scan cases of api/profile/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, type MoneyCaseEntry, sendJson } from '../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 30,
    file: `${API}profile/route.ts`,
    method: 'GET',
    load: () => import('../../../../src/app/api/profile/route'),
    request: get('/api/profile'),
    expectStatus: 200,
  },
  {
    order: 40,
    file: `${API}profile/route.ts`,
    method: 'PATCH',
    load: () => import('../../../../src/app/api/profile/route'),
    request: sendJson('PATCH', '/api/profile', { language: 'es', ipadDrawing: 'pencil' }),
    expectStatus: 200,
  },
];
