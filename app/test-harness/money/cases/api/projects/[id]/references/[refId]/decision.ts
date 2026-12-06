// EZD-2074: the money-scan cases of api/projects/[id]/references/[refId]/decision/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { API, type MoneyCaseEntry, sendJson } from '../../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-910: Keep or Accept a version of a reference that is not there (404). The answer is { ok: true } (no money).
  {
    order: 420,
    file: `${API}projects/[id]/references/[refId]/decision/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../../src/app/api/projects/[id]/references/[refId]/decision/route'),
    request: async (env) => {
      const refId = randomUUID();
      return {
        ...(await sendJson('POST', `/api/projects/${env.projectId}/references/${refId}/decision`, {
          versionId: randomUUID(),
          decision: 'accepted',
        })()),
        params: { id: env.projectId, refId },
      };
    },
    expectStatus: 404,
    note: 'EZD-910: no reference in the money project, so not found (no money)',
  },
];
