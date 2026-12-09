// EZD-1116: the money-scan case of api/projects/[id]/renders/[renderId]/download/route.ts (Download on the Render view).
// An unknown render answers 404 render_not_found. The labeled image holds no money. Test-only.
import { randomUUID } from 'node:crypto';
import { API, BASE, type MoneyCaseEntry } from '../../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2300,
    file: `${API}projects/[id]/renders/[renderId]/download/route.ts`,
    method: 'GET',
    load: () =>
      import('../../../../../../../../src/app/api/projects/[id]/renders/[renderId]/download/route'),
    request: async (env) => {
      const renderId = randomUUID();
      return {
        request: new Request(`${BASE}/api/projects/${env.projectId}/renders/${renderId}/download`),
        params: { id: env.projectId, renderId },
      };
    },
    expectStatus: 404,
    note: 'EZD-1116: Download of an unknown render; 404 render_not_found (no money)',
  },
];
