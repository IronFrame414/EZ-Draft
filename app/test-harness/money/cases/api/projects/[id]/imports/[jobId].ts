// EZD-2074: the money-scan cases of api/projects/[id]/imports/[jobId]/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, made, type MoneyCaseEntry, sendJson } from '../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 500,
    file: `${API}projects/[id]/imports/[jobId]/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../../src/app/api/projects/[id]/imports/[jobId]/route'),
    request: async (env) => {
      const jobId = made(env, 'jobId');
      return {
        request: new Request(`${BASE}/api/projects/${env.projectId}/imports/${jobId}`),
        params: { id: env.projectId, jobId },
      };
    },
    expectStatus: 404,
    note: 'EZD-307: the made job is not an import, so not found; a review holds detected items and file names (no money)',
  },
  {
    order: 510,
    file: `${API}projects/[id]/imports/[jobId]/route.ts`,
    method: 'PATCH',
    load: () => import('../../../../../../../src/app/api/projects/[id]/imports/[jobId]/route'),
    request: async (env) => {
      const jobId = made(env, 'jobId');
      return {
        ...(await sendJson('PATCH', `/api/projects/${env.projectId}/imports/${jobId}`, {
          mode: 'by_room',
          changes: [{ item_id: 'w1', decision: 'accepted', fix: null }],
        })()),
        params: { id: env.projectId, jobId },
      };
    },
    expectStatus: 404,
    note: 'EZD-309: the made job is not an import, so not found; review changes hold decisions and geometry (no money)',
  },
];
