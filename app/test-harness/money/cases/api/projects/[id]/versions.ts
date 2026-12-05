// EZD-2074: the money-scan cases of api/projects/[id]/versions/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-122: the Versions panel routes, after the send so the thumbnail cases' version stays the newest.
  {
    order: 1750,
    file: `${API}projects/[id]/versions/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/versions/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/versions`),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-122: the version list; 200 { versions } (no money)',
  },
];
