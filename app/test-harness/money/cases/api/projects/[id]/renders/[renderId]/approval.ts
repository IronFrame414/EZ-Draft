// EZD-1114: the money-scan case of api/projects/[id]/renders/[renderId]/approval/route.ts (Approve, Reject, Mark
// client-ready, Hide from client). An unknown render answers 404 render_not_found. Test-only.
import { randomUUID } from 'node:crypto';
import { API, BASE, type MoneyCaseEntry } from '../../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2298,
    file: `${API}projects/[id]/renders/[renderId]/approval/route.ts`,
    method: 'POST',
    load: () =>
      import('../../../../../../../../src/app/api/projects/[id]/renders/[renderId]/approval/route'),
    request: async (env) => {
      const renderId = randomUUID();
      return {
        request: new Request(`${BASE}/api/projects/${env.projectId}/renders/${renderId}/approval`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'approve' }),
        }),
        params: { id: env.projectId, renderId },
      };
    },
    expectStatus: 404,
    note: 'EZD-1114: Approve of an unknown render; 404 render_not_found (no money)',
  },
];
