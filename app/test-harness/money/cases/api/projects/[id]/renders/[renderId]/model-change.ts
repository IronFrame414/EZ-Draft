// EZD-1115: the money-scan case of api/projects/[id]/renders/[renderId]/model-change/route.ts (Keep as-is, Mark
// outdated, Hide from client until re-rendered). An unknown render answers 404 render_not_found. Test-only.
import { randomUUID } from 'node:crypto';
import { API, BASE, type MoneyCaseEntry } from '../../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2299,
    file: `${API}projects/[id]/renders/[renderId]/model-change/route.ts`,
    method: 'POST',
    load: () =>
      import('../../../../../../../../src/app/api/projects/[id]/renders/[renderId]/model-change/route'),
    request: async (env) => {
      const renderId = randomUUID();
      return {
        request: new Request(`${BASE}/api/projects/${env.projectId}/renders/${renderId}/model-change`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ choice: 'keep' }),
        }),
        params: { id: env.projectId, renderId },
      };
    },
    expectStatus: 404,
    note: 'EZD-1115: Keep as-is on an unknown render; 404 render_not_found (no money)',
  },
];
