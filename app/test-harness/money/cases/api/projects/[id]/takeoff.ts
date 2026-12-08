// EZD-1613: the money-scan case of api/projects/[id]/takeoff/route.ts. The stored takeoff is quantities only (13b R2),
// so the answer carries no money field for any member. Test-only.
import { API, BASE, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1760,
    file: `${API}projects/[id]/takeoff/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/takeoff/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/takeoff`),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-1613: the newest stored takeoff; 200 { takeoff } (quantities only, no money)',
  },
];
