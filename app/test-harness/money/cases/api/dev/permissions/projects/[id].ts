// EZD-2074: the money-scan cases of api/dev/permissions/projects/[id]/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, type MoneyCaseEntry, sendJson } from '../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 550,
    file: `${API}dev/permissions/projects/[id]/route.ts`,
    method: 'PATCH',
    load: () => import('../../../../../../../src/app/api/dev/permissions/projects/[id]/route'),
    request: async (env) => ({
      ...(await sendJson('PATCH', `/api/dev/permissions/projects/${env.projectId}`, {
        name: 'Money check',
      })()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
  },
];
