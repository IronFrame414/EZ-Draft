// EZD-2074: the money-scan cases of api/projects/[id]/imports/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, made, type MoneyCaseEntry, sendJson } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 220,
    file: `${API}projects/[id]/imports/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/projects/[id]/imports/route'),
    request: async (env) => ({
      ...(await sendJson('POST', `/api/projects/${env.projectId}/imports`, {
        sourceFileIds: [made(env, 'uploadStepFileId')],
      })()),
      params: { id: env.projectId },
    }),
    expectStatus: 202,
    note: 'EZD-301: project id and source file ids (no money)',
  },
];
