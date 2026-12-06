// EZD-2074: the money-scan cases of api/projects/[id]/references/[refId]/files/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { API, get, type MoneyCaseEntry } from '../../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 290,
    file: `${API}projects/[id]/references/[refId]/files/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../../../src/app/api/projects/[id]/references/[refId]/files/route'),
    request: async (env) => {
      const refId = randomUUID();
      return {
        ...(await get(`/api/projects/${env.projectId}/references/${refId}/files`)()),
        params: { id: env.projectId, refId },
      };
    },
    expectStatus: 404,
    note: 'EZD-901b: no reference in the money project, so not found (no money)',
  },
];
