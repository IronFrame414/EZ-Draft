// EZD-2074: the money-scan cases of api/projects/[id]/field-measure/reopen/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, type MoneyCaseEntry, sendJson } from '../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-1419: the office reopens sent field measure rooms; nothing sent yet answers not_sent.
  {
    order: 1030,
    file: `${API}projects/[id]/field-measure/reopen/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../src/app/api/projects/[id]/field-measure/reopen/route'),
    request: async (env) => ({
      ...(await sendJson('POST', `/api/projects/${env.projectId}/field-measure/reopen`, {})()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-1419: reopens sent field measure rooms; 200 { status } (no money)',
  },
];
