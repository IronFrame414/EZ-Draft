// EZD-1110: the money-scan case of api/projects/[id]/renders/[renderId]/retry/route.ts (Retry on a failed render). An
// unknown render answers 404 render_not_found. Test-only.
import { randomUUID } from 'node:crypto';
import { API, BASE, type MoneyCaseEntry } from '../../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2290,
    file: `${API}projects/[id]/renders/[renderId]/retry/route.ts`,
    method: 'POST',
    load: () =>
      import('../../../../../../../../src/app/api/projects/[id]/renders/[renderId]/retry/route'),
    request: async (env) => {
      const renderId = randomUUID();
      return {
        request: new Request(`${BASE}/api/projects/${env.projectId}/renders/${renderId}/retry`, {
          method: 'POST',
        }),
        params: { id: env.projectId, renderId },
      };
    },
    expectStatus: 404,
    note: 'EZD-1110: Retry of an unknown render; 404 render_not_found (no money)',
  },
];
