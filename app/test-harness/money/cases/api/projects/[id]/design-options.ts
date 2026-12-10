// EZD-1206: the money-scan case of api/projects/[id]/design-options/route.ts (GET): the S07 status pill's read, per
// option group the Version N of its newest client send; group ids and numbers only, never an option cost line.
// Test-only.
import { API, BASE, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2321,
    file: `${API}projects/[id]/design-options/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/design-options/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/design-options`),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-1206: the option groups in a client send; 200 { sent } (group ids and version numbers, no money)',
  },
];
