// EZD-2074: the money-scan cases of api/projects/[id]/references/[refId]/versions/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { API, type MoneyCaseEntry, sendJson } from '../../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-908: a new version of a reference that is not there (404). The answer is a job id (no money).
  {
    order: 390,
    file: `${API}projects/[id]/references/[refId]/versions/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../../src/app/api/projects/[id]/references/[refId]/versions/route'),
    request: async (env) => {
      const refId = randomUUID();
      return {
        ...(await sendJson('POST', `/api/projects/${env.projectId}/references/${refId}/versions`, {
          sourceFileId: randomUUID(),
          revLabel: 'C',
        })()),
        params: { id: env.projectId, refId },
      };
    },
    expectStatus: 404,
    note: 'EZD-908: no reference in the money project, so not found (no money)',
  },
];
