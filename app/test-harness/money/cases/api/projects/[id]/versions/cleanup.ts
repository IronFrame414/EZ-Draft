// EZD-2074: the money-scan cases of api/projects/[id]/versions/cleanup/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, JSON_HEADERS, type MoneyCaseEntry } from '../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1790,
    file: `${API}projects/[id]/versions/cleanup/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../../src/app/api/projects/[id]/versions/cleanup/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/versions/cleanup`),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-123: the cleanup sheet rows; 200 { rows, graceDays, ageDays } (no money)',
  },
  {
    order: 1800,
    file: `${API}projects/[id]/versions/cleanup/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../src/app/api/projects/[id]/versions/cleanup/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/versions/cleanup`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ lockEpoch: 0, keep: [], remove: [] }),
      }),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-123: cleanup Save choices with nothing chosen; 200 { kept, deleted } (no money)',
  },
];
