// EZD-1111: the money-scan cases of api/projects/[id]/renders/[renderId]/route.ts (the Render view). An unknown render
// answers 404 render_not_found on GET and PATCH; the view's costUsd is sent only with See company costs (checked with a
// real render in app/src/server/renders/render-view.db.test.ts and the route test). Test-only.
import { randomUUID } from 'node:crypto';
import { API, BASE, type MoneyCaseEntry } from '../../../../../route-cases';

const FILE = `${API}projects/[id]/renders/[renderId]/route.ts`;
const load = () => import('../../../../../../../src/app/api/projects/[id]/renders/[renderId]/route');

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2291,
    file: FILE,
    method: 'GET',
    load,
    request: async (env) => {
      const renderId = randomUUID();
      return {
        request: new Request(`${BASE}/api/projects/${env.projectId}/renders/${renderId}`),
        params: { id: env.projectId, renderId },
      };
    },
    expectStatus: 404,
    note: 'EZD-1111: the Render view of an unknown render; 404 render_not_found (no money)',
  },
  {
    order: 2292,
    file: FILE,
    method: 'PATCH',
    load,
    request: async (env) => {
      const renderId = randomUUID();
      return {
        request: new Request(`${BASE}/api/projects/${env.projectId}/renders/${renderId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: 'K-01' }),
        }),
        params: { id: env.projectId, renderId },
      };
    },
    expectStatus: 404,
    note: 'EZD-1111: a code edit of an unknown render; 404 render_not_found (no money)',
  },
];
