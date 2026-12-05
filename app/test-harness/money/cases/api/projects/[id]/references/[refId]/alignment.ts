// EZD-2074: the money-scan cases of api/projects/[id]/references/[refId]/alignment/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { API, type MoneyCaseEntry, sendJson } from '../../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-903: the alignment of a reference that is not there (404). The answer is the alignment numbers and a floor id
  // (no money).
  {
    order: 300,
    file: `${API}projects/[id]/references/[refId]/alignment/route.ts`,
    method: 'PUT',
    load: () => import('../../../../../../../../src/app/api/projects/[id]/references/[refId]/alignment/route'),
    request: async (env) => {
      const refId = randomUUID();
      return {
        ...(await sendJson('PUT', `/api/projects/${env.projectId}/references/${refId}/alignment`, {
          alignment: null,
          floorId: null,
        })()),
        params: { id: env.projectId, refId },
      };
    },
    expectStatus: 404,
    note: 'EZD-903: no reference in the money project, so not found (no money)',
  },
];
