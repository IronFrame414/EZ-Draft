// EZD-1710: the money-scan case of api/settings/code-rules/route.ts. `order` is the run position across all case
// files (cases/index.ts sorts by it). Test-only.
import { API, get, type MoneyCaseEntry } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1291,
    file: `${API}settings/code-rules/route.ts`,
    method: 'GET',
    load: () => import('../../../../../src/app/api/settings/code-rules/route'),
    request: get('/api/settings/code-rules'),
    expectStatus: 200,
    note: 'EZD-1710: every registered code rule with the company review; 200 { rules, userName } (no money)',
  },
];
