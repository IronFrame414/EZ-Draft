// EZD-1710: the money-scan cases of api/settings/code-rules/[ruleId]/route.ts (Mark verified, Edit rule). `order` is
// the run position across all case files (cases/index.ts sorts by it). Test-only.
import { API, sendJson, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1292,
    file: `${API}settings/code-rules/[ruleId]/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/settings/code-rules/[ruleId]/route'),
    request: async () => ({
      ...(await sendJson('POST', '/api/settings/code-rules/R3-049', { note: 'Money scan' })()),
      params: { ruleId: 'R3-049' },
    }),
    expectStatus: 200,
    note: 'EZD-1710: Mark verified; 200 { ruleId, verifiedAt, note, sectionNext } (no money)',
  },
  {
    order: 1293,
    file: `${API}settings/code-rules/[ruleId]/route.ts`,
    method: 'PATCH',
    load: () => import('../../../../../../src/app/api/settings/code-rules/[ruleId]/route'),
    request: async () => ({
      ...(await sendJson('PATCH', '/api/settings/code-rules/R3-049', { sectionNext: '', note: 'Money scan' })()),
      params: { ruleId: 'R3-049' },
    }),
    expectStatus: 200,
    note: 'EZD-1710: Edit rule; 200 { ruleId, verifiedAt, note, sectionNext } (no money)',
  },
];
