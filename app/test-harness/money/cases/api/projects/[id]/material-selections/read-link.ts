// EZD-3130: the money-scan cases of api/projects/[id]/material-selections/read-link/route.ts (a selection form's Read
// of a product link). POST queues the read (kick mocked); GET answers the member's own read of the project as a
// selection form fills it: never the page price, whatever the member's permissions. The GET reads a row the case writes
// for the member with page_cost 289 (route-cases.ts catalogReadFor). Test-only.
import { API, BASE, catalogReadFor, type MoneyCaseEntry, sendJson } from '../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2540,
    file: `${API}projects/[id]/material-selections/read-link/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../src/app/api/projects/[id]/material-selections/read-link/route'),
    request: async (env) => ({
      ...(await sendJson('POST', `/api/projects/${env.projectId}/material-selections/read-link`, {
        url: 'https://shop.example.com/kitchen/faucets/pull-down-kitchen-faucet',
      })()),
      params: { id: env.projectId },
    }),
    expectStatus: 202,
    note: 'EZD-3130: 202 { jobId } (no money)',
  },
  {
    order: 2541,
    file: `${API}projects/[id]/material-selections/read-link/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../../src/app/api/projects/[id]/material-selections/read-link/route'),
    request: async (env) => ({
      request: new Request(
        `${BASE}/api/projects/${env.projectId}/material-selections/read-link?id=${await catalogReadFor(env)}`,
      ),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-3130: 200 { read } with name, size and image link only (no pageCost, even with See company costs)',
  },
];
