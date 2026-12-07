// EZD-920: the money-scan case of api/projects/[id]/finish-suggestions/[suggestionId]/route.ts. Confirm reads supplier
// files (cost files), so a member without See company costs is refused (403, no body). The answer is a kind, an item id
// and a date (no prices). `order` is the run position across all case files (cases/index.ts sorts by it). Test-only.
import { randomUUID } from 'node:crypto';
import { API, type MoneyCaseEntry, sendJson } from '../../../../../route-cases';

const load = () => import('../../../../../../../src/app/api/projects/[id]/finish-suggestions/[suggestionId]/route');

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 376,
    file: `${API}projects/[id]/finish-suggestions/[suggestionId]/route.ts`,
    method: 'POST',
    load,
    request: async (env) => {
      const jobId = randomUUID();
      return {
        ...(await sendJson('POST', `/api/projects/${env.projectId}/finish-suggestions/${jobId}`, {
          kind: 'door_style',
          itemId: randomUUID(),
          apply: false,
          lockEpoch: 0,
        })()),
        params: { id: env.projectId, suggestionId: jobId },
      };
    },
    expectStatus: 404,
    expectStatusWithout: { permission: 'see_company_costs', status: 403 },
    note: 'EZD-920: Confirm of a suggestion that is not there; 404 (no prices)',
  },
];
