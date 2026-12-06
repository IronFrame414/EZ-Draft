// EZD-2074: the money-scan cases of api/catalog/read-link/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, catalogReadFor, type MoneyCaseEntry, sendJson } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-1603: the Add product link read. POST queues the read (kick mocked); GET answers the member's own read, with
  // pageCost only for See company costs; DELETE removes it. GET and DELETE read a row the case writes for the member.
  {
    order: 700,
    file: `${API}catalog/read-link/route.ts`,
    method: 'POST',
    load: () => import('../../../../../src/app/api/catalog/read-link/route'),
    request: (env) =>
      sendJson('POST', '/api/catalog/read-link', {
        projectId: env.projectId,
        url: 'https://shop.example.com/kitchen/faucets/pull-down-kitchen-faucet',
      })(),
    expectStatus: 202,
    note: 'EZD-1603: 202 { jobId } (no money)',
  },
  {
    order: 710,
    file: `${API}catalog/read-link/route.ts`,
    method: 'GET',
    load: () => import('../../../../../src/app/api/catalog/read-link/route'),
    request: async (env) => ({ request: new Request(`${BASE}/api/catalog/read-link?id=${await catalogReadFor(env)}`) }),
    expectStatus: 200,
    note: 'EZD-1603: 200 { read } (pageCost with See company costs)',
  },
  {
    order: 720,
    file: `${API}catalog/read-link/route.ts`,
    method: 'DELETE',
    load: () => import('../../../../../src/app/api/catalog/read-link/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/catalog/read-link?id=${await catalogReadFor(env)}`, { method: 'DELETE' }),
    }),
    expectStatus: 204,
    note: 'EZD-1603: 204 (no body)',
  },
];
