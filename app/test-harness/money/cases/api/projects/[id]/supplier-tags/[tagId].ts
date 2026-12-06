// EZD-2074: the money-scan cases of api/projects/[id]/supplier-tags/[tagId]/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { API, type MoneyCaseEntry, sendJson } from '../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 370,
    file: `${API}projects/[id]/supplier-tags/[tagId]/route.ts`,
    method: 'PATCH',
    load: () => import('../../../../../../../src/app/api/projects/[id]/supplier-tags/[tagId]/route'),
    request: async (env) => {
      const tagId = randomUUID();
      return {
        ...(await sendJson('PATCH', `/api/projects/${env.projectId}/supplier-tags/${tagId}`, {
          boxId: randomUUID(),
          lockEpoch: 0,
        })()),
        params: { id: env.projectId, tagId },
      };
    },
    expectStatus: 404,
    expectStatusWithout: { permission: 'see_company_costs', status: 403 },
    note: 'EZD-917: a link of a tag that is not there; 404 (no money)',
  },
];
