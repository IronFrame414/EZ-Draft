// EZD-1420: the money-scan cases of api/projects/[id]/field-tasks/publish/route.ts. Test-only.
import { API, type MoneyCaseEntry, sendJson } from '../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-1420: Publish all drafts.
  {
    order: 1085,
    file: `${API}projects/[id]/field-tasks/publish/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../src/app/api/projects/[id]/field-tasks/publish/route'),
    request: async (env) => ({
      ...(await sendJson('POST', `/api/projects/${env.projectId}/field-tasks/publish`, {})()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-1420: publishes drafts; 200 { published } (no money)',
  },
];
