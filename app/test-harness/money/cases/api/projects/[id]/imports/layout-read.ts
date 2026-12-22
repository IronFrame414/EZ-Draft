// EZD-3155: the money-scan case of api/projects/[id]/imports/layout-read/route.ts. `order` is the run position across
// all case files (cases/index.ts sorts by it). Test-only.
import { API, BASE, type MoneyCaseEntry } from '../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 225,
    file: `${API}projects/[id]/imports/layout-read/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../../src/app/api/projects/[id]/imports/layout-read/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/imports/layout-read`),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-3155: whether an AI key is set; the estimated read cost (costUsd) only with See company costs',
  },
];
