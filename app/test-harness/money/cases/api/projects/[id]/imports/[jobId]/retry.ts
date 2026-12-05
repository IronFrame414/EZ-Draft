// EZD-2074: the money-scan cases of api/projects/[id]/imports/[jobId]/retry/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, made, type MoneyCaseEntry, sendJson } from '../../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 540,
    file: `${API}projects/[id]/imports/[jobId]/retry/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../../src/app/api/projects/[id]/imports/[jobId]/retry/route'),
    request: async (env) => {
      const jobId = made(env, 'jobId');
      return {
        ...(await sendJson('POST', `/api/projects/${env.projectId}/imports/${jobId}/retry`, {})()),
        params: { id: env.projectId, jobId },
      };
    },
    expectStatus: 404,
    note: 'EZD-314: the made job is not an import, so not found; Retry answers a status (no money)',
  },
];
