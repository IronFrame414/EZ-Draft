// EZD-922b: the money-scan case of api/projects/[id]/supplier-tags/report-read/route.ts. The read state of an order
// report is a cost file's (Q-0323), so a member without See company costs is refused (403, no body). The answer is a
// status, a job id and a percent (no money). `order` is the run position across all case files (cases/index.ts sorts
// by it); it reads no env.created id. Test-only.
import { randomUUID } from 'node:crypto';
import { API, get, type MoneyCaseEntry } from '../../../../../route-cases';

const load = () =>
  import('../../../../../../../src/app/api/projects/[id]/supplier-tags/report-read/route');

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 375,
    file: `${API}projects/[id]/supplier-tags/report-read/route.ts`,
    method: 'GET',
    load,
    request: async (env) => ({
      ...(await get(
        `/api/projects/${env.projectId}/supplier-tags/report-read?file=${randomUUID()}`,
      )()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    expectStatusWithout: { permission: 'see_company_costs', status: 403 },
    note: 'EZD-922b: no read of a file that is not there, so { read: none } (no money)',
  },
];
