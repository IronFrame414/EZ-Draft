// EZD-2074: the money-scan cases of api/projects/[id]/thumbnail/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1600,
    file: `${API}projects/[id]/thumbnail/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/thumbnail/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/thumbnail`),
      params: { id: env.projectId },
    }),
    expectStatus: 302,
    note: 'EZD-224: the card image; 302 to a signed link, empty body (no money)',
  },
];
