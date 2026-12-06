// EZD-920: the money-scan cases of api/projects/[id]/finish-suggestions/route.ts. The state and the start read supplier
// files (cost files), so a member without See company costs is refused (403, no body). The answers are catalog item
// names, brands, lines and finishes and a job id (no prices). `order` is the run position across all case files
// (cases/index.ts sorts by it); these run before the lock case (380), which releases nothing. Test-only.
import { randomUUID } from 'node:crypto';
import { API, get, type MoneyCaseEntry, sendJson } from '../../../../route-cases';

const load = () => import('../../../../../../src/app/api/projects/[id]/finish-suggestions/route');

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 376,
    file: `${API}projects/[id]/finish-suggestions/route.ts`,
    method: 'GET',
    load,
    request: async (env) => ({
      ...(await get(`/api/projects/${env.projectId}/finish-suggestions?file=${randomUUID()}`)()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    expectStatusWithout: { permission: 'see_company_costs', status: 403 },
    note: 'EZD-920: no read of a file that is not there, so { finishes: none } (no prices)',
  },
  {
    order: 376,
    file: `${API}projects/[id]/finish-suggestions/route.ts`,
    method: 'POST',
    load,
    request: async (env) => ({
      ...(await sendJson('POST', `/api/projects/${env.projectId}/finish-suggestions`, {
        sourceFileId: randomUUID(),
      })()),
      params: { id: env.projectId },
    }),
    expectStatus: 404,
    expectStatusWithout: { permission: 'see_company_costs', status: 403 },
    note: 'EZD-920: a read of a supplier file that is not there; 404 (no prices)',
  },
];
