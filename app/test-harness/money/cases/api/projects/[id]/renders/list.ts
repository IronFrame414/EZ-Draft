// EZD-1110: the money-scan case of api/projects/[id]/renders/list/route.ts (the Render tab's Renders list). It runs after
// the renders POST start case (order 2270), so the list holds that pending render; the list sends no cost. Test-only.
import { API, get, type MoneyCaseEntry } from '../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2280,
    file: `${API}projects/[id]/renders/list/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../../src/app/api/projects/[id]/renders/list/route'),
    request: async (env) => ({
      ...(await get(`/api/projects/${env.projectId}/renders/list`)()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-1110: the Renders list; 200 { renders, nextRenderNo, retryTiers } (no money)',
  },
];
