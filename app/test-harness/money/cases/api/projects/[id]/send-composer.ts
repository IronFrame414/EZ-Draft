// EZD-1215: the money-scan case of api/projects/[id]/send-composer/route.ts. Runs after the finish offer case
// (finish-offers.ts, order 2310), whose offer holds a catalog item with every money column, so the composer read lists
// it by name only. Test-only.
import { API, BASE, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2320,
    file: `${API}projects/[id]/send-composer/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/send-composer/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/send-composer`),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-1215: the Send composer lists; 200 { composer } (names only, no money)',
  },
];
