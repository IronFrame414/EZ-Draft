// EZD-1213: the money-scan case of api/projects/[id]/renders/[renderId]/send/route.ts (Send image, Copy link on the
// Render view). An unknown render answers 404 render_not_found. The link and the labelled image hold no money.
// Test-only.
import { randomUUID } from 'node:crypto';
import { API, BASE, type MoneyCaseEntry } from '../../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2301,
    file: `${API}projects/[id]/renders/[renderId]/send/route.ts`,
    method: 'POST',
    load: () =>
      import('../../../../../../../../src/app/api/projects/[id]/renders/[renderId]/send/route'),
    request: async (env) => {
      const renderId = randomUUID();
      return {
        request: new Request(`${BASE}/api/projects/${env.projectId}/renders/${renderId}/send`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: false }),
        }),
        params: { id: env.projectId, renderId },
      };
    },
    expectStatus: 404,
    note: 'EZD-1213: Copy link of an unknown render; 404 render_not_found (no money)',
  },
];
