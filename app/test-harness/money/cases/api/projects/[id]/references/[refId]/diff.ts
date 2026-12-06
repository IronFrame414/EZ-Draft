// EZD-2074: the money-scan cases of api/projects/[id]/references/[refId]/diff/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { API, get, type MoneyCaseEntry, sendJson } from '../../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-909b: the change list of a pair of versions of a reference that is not there (404). The answer is entity
  // layers, types, labels, boxes, values and affected ids (no money).
  {
    order: 400,
    file: `${API}projects/[id]/references/[refId]/diff/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../../../src/app/api/projects/[id]/references/[refId]/diff/route'),
    request: async (env) => {
      const refId = randomUUID();
      return {
        ...(await get(
          `/api/projects/${env.projectId}/references/${refId}/diff?from=${randomUUID()}&to=${randomUUID()}`,
        )()),
        params: { id: env.projectId, refId },
      };
    },
    expectStatus: 404,
    note: 'EZD-909b: no reference in the money project, so not found (no money)',
  },
  {
    order: 410,
    file: `${API}projects/[id]/references/[refId]/diff/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../../src/app/api/projects/[id]/references/[refId]/diff/route'),
    request: async (env) => {
      const refId = randomUUID();
      return {
        ...(await sendJson('POST', `/api/projects/${env.projectId}/references/${refId}/diff`, {
          fromVersionId: randomUUID(),
          toVersionId: randomUUID(),
        })()),
        params: { id: env.projectId, refId },
      };
    },
    expectStatus: 404,
    note: 'EZD-909b: no reference in the money project, so not found (no money)',
  },
];
