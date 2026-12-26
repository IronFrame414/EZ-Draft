// EZD-3135b: the money-scan cases of api/projects/[id]/surface-approvals/route.ts. `order` is the run position across
// all case files (cases/index.ts sorts by it), so a case that reads an id from env.created runs after the case that
// sets it. Test-only.
import { API, BASE, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1671,
    file: `${API}projects/[id]/surface-approvals/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/surface-approvals/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/surface-approvals`),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: "EZD-3135b: the client's surface approvals on a project; 200 { approvals } (no money)",
  },
];
