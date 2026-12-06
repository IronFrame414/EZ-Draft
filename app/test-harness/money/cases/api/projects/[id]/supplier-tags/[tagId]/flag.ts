// EZD-919: the money-scan case of api/projects/[id]/supplier-tags/[tagId]/flag/route.ts. `order` is the run position
// across all case files (cases/index.ts sorts by it); it reads no env.created id. Test-only.
import { randomUUID } from 'node:crypto';
import { API, type MoneyCaseEntry, sendJson } from '../../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 374,
    file: `${API}projects/[id]/supplier-tags/[tagId]/flag/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../../src/app/api/projects/[id]/supplier-tags/[tagId]/flag/route'),
    request: async (env) => {
      const tagId = randomUUID();
      return {
        ...(await sendJson('POST', `/api/projects/${env.projectId}/supplier-tags/${tagId}/flag`, {})()),
        params: { id: env.projectId, tagId },
      };
    },
    expectStatus: 404,
    expectStatusWithout: { permission: 'see_company_costs', status: 403 },
    note: 'EZD-919: a flag of a tag that is not there; 404 (no money)',
  },
];
