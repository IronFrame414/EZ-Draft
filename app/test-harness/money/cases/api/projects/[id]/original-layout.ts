// EZD-3038a: the money-scan cases of api/projects/[id]/original-layout/route.ts. `order` is the run position across
// all case files (cases/index.ts sorts by it); last, so the
// version it freezes never becomes the newest checkpoint the thumbnail cases read. Test-only.
import { API, BASE, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2541,
    file: `${API}projects/[id]/original-layout/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/projects/[id]/original-layout/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/original-layout`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'set' }),
      }),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-3038a: set the Original layout; 200 { originalLayout: { versionId, reopened } } (no money)',
  },
  {
    order: 2542,
    file: `${API}projects/[id]/original-layout/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/original-layout/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/original-layout`),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-3038a: the Original layout state; 200 { originalLayout: { versionId, reopened } } (no money)',
  },
];
