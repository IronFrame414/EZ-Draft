// EZD-2074: the money-scan cases of api/profile/ai-key/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { API, BASE, type MoneyCaseEntry, sendJson } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1480,
    file: `${API}profile/ai-key/route.ts`,
    method: 'POST',
    load: () => import('../../../../../src/app/api/profile/ai-key/route'),
    request: sendJson('POST', '/api/profile/ai-key', {
      key: 'sk-ant-api03-EZD5601MONEY' + randomUUID().replaceAll('-', ''),
    }),
    expectStatus: 200,
    note: 'EZD-5601: the built-in key-check recording answers 200, so the key is stored (E4)',
  },
  {
    order: 1490,
    file: `${API}profile/ai-key/route.ts`,
    method: 'DELETE',
    load: () => import('../../../../../src/app/api/profile/ai-key/route'),
    request: async () => ({
      request: new Request(`${BASE}/api/profile/ai-key`, { method: 'DELETE' }),
    }),
    expectStatus: 200,
    note: 'EZD-5601: removes the key the case before stored (E4)',
  },
];
