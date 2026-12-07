// EZD-1420: the money-scan cases of api/projects/[id]/field-tasks/draft/route.ts. Test-only.
import { API, type MoneyCaseEntry, sendJson } from '../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-1420: Draft tasks with AI queues the draft job (the runner is not started in the money test).
  {
    order: 1086,
    file: `${API}projects/[id]/field-tasks/draft/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../src/app/api/projects/[id]/field-tasks/draft/route'),
    request: async (env) => ({
      ...(await sendJson('POST', `/api/projects/${env.projectId}/field-tasks/draft`, {})()),
      params: { id: env.projectId },
    }),
    expectStatus: 202,
    note: 'EZD-1420: queues the AI field task draft job; 202 { jobId } (no money)',
  },
];
