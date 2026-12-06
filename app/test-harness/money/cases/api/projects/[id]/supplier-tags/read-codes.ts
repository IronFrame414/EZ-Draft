// EZD-918: the money-scan cases of api/projects/[id]/supplier-tags/read-codes/route.ts. The state, the start and Confirm
// or Skip read supplier files and order lines (cost files), so a member without See company costs is refused (403, no
// body). The answers are codes, points and a job id (no money). `order` is the run position across all case files
// (cases/index.ts sorts by it); these run before the lock case (380), which releases nothing. Test-only.
import { randomUUID } from 'node:crypto';
import { API, get, type MoneyCaseEntry, sendJson } from '../../../../../route-cases';

const load = () => import('../../../../../../../src/app/api/projects/[id]/supplier-tags/read-codes/route');

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 375,
    file: `${API}projects/[id]/supplier-tags/read-codes/route.ts`,
    method: 'GET',
    load,
    request: async (env) => ({
      ...(await get(`/api/projects/${env.projectId}/supplier-tags/read-codes?file=${randomUUID()}`)()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    expectStatusWithout: { permission: 'see_company_costs', status: 403 },
    note: 'EZD-918: no read of a file that is not there, so { read: none } (no money)',
  },
  {
    order: 375,
    file: `${API}projects/[id]/supplier-tags/read-codes/route.ts`,
    method: 'POST',
    load,
    request: async (env) => ({
      ...(await sendJson('POST', `/api/projects/${env.projectId}/supplier-tags/read-codes`, {
        sourceFileId: randomUUID(),
      })()),
      params: { id: env.projectId },
    }),
    expectStatus: 404,
    expectStatusWithout: { permission: 'see_company_costs', status: 403 },
    note: 'EZD-918: a read of a supplier file that is not there; 404 (no money)',
  },
  {
    order: 375,
    file: `${API}projects/[id]/supplier-tags/read-codes/route.ts`,
    method: 'PATCH',
    load,
    request: async (env) => ({
      ...(await sendJson('PATCH', `/api/projects/${env.projectId}/supplier-tags/read-codes`, {
        jobId: randomUUID(),
        index: 0,
        decision: 'skip',
        lockEpoch: 0,
      })()),
      params: { id: env.projectId },
    }),
    expectStatus: 404,
    expectStatusWithout: { permission: 'see_company_costs', status: 403 },
    note: 'EZD-918: Skip of a suggestion that is not there; 404 (no money)',
  },
];
