// EZD-2074: the money-scan cases of api/projects/[id]/selections/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1670,
    file: `${API}projects/[id]/selections/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/selections/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/selections`),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: "EZD-1208: the client's choices on a project; 200 { selections } (no money)",
  },
];
