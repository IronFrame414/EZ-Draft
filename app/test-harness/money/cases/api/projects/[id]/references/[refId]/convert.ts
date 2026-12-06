// EZD-906: the money-scan case of api/projects/[id]/references/[refId]/convert/route.ts. `order` is the run position
// across all case files (cases/index.ts sorts by it). Test-only.
import { randomUUID } from 'node:crypto';
import { API, type MoneyCaseEntry, sendJson } from '../../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-906: converting a layer of a reference that is not there (404). The answer is a project id and a job id (no
  // money).
  {
    order: 2080,
    file: `${API}projects/[id]/references/[refId]/convert/route.ts`,
    method: 'POST',
    load: () =>
      import('../../../../../../../../src/app/api/projects/[id]/references/[refId]/convert/route'),
    request: async (env) => {
      const refId = randomUUID();
      return {
        ...(await sendJson('POST', `/api/projects/${env.projectId}/references/${refId}/convert`, {
          layers: [{ name: 'A-WALL', role: 'walls' }],
        })()),
        params: { id: env.projectId, refId },
      };
    },
    expectStatus: 404,
    note: 'EZD-906: no reference in the money project, so not found (no money)',
  },
];
