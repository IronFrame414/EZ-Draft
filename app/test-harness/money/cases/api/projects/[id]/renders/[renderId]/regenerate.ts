// EZD-1113: the money-scan cases of api/projects/[id]/renders/[renderId]/regenerate/route.ts (Fix marked area,
// Regenerate, Rerun with tweak's settings). An unknown render answers 404 render_not_found on GET and POST. Test-only.
import { randomUUID } from 'node:crypto';
import { API, BASE, type MoneyCaseEntry } from '../../../../../../route-cases';

const FILE = `${API}projects/[id]/renders/[renderId]/regenerate/route.ts`;
const load = () =>
  import('../../../../../../../../src/app/api/projects/[id]/renders/[renderId]/regenerate/route');

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2296,
    file: FILE,
    method: 'GET',
    load,
    request: async (env) => {
      const renderId = randomUUID();
      return {
        request: new Request(`${BASE}/api/projects/${env.projectId}/renders/${renderId}/regenerate`),
        params: { id: env.projectId, renderId },
      };
    },
    expectStatus: 404,
    note: 'EZD-1113: Rerun settings of an unknown render; 404 render_not_found (no money)',
  },
  {
    order: 2297,
    file: FILE,
    method: 'POST',
    load,
    request: async (env) => {
      const renderId = randomUUID();
      return {
        request: new Request(`${BASE}/api/projects/${env.projectId}/renders/${renderId}/regenerate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'regenerate' }),
        }),
        params: { id: env.projectId, renderId },
      };
    },
    expectStatus: 404,
    note: 'EZD-1113: Regenerate of an unknown render; 404 render_not_found (no money)',
  },
];
