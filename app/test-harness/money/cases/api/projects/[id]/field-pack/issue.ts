// EZD-1421: the money-scan cases of api/projects/[id]/field-pack/issue/route.ts. Test-only.
import { API, type MoneyCaseEntry, sendJson } from '../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-1421: Issue field pack, after Publish all drafts (order 1085) so the project has a published task.
  {
    order: 1086,
    file: `${API}projects/[id]/field-pack/issue/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../src/app/api/projects/[id]/field-pack/issue/route'),
    request: async (env) => ({
      // EZD-1411 (Q-0209): the issue carries the responsibility tick.
      ...(await sendJson('POST', `/api/projects/${env.projectId}/field-pack/issue`, { acknowledged: true })()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-1421: issues the field pack; 200 { issueId, issuedAt, modelVersionId, notified, pdfJobId } (no money)',
  },
];
