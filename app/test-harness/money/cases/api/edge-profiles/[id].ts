// EZD-1617: the money-scan cases of api/edge-profiles/[id]/route.ts. `order` is the run position across all case files
// (cases/index.ts sorts by it); these read the profile the POST case (1721) added. Test-only.
import { API, BASE, made, type MoneyCaseEntry, sendJson } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1722,
    file: `${API}edge-profiles/[id]/route.ts`,
    method: 'PATCH',
    load: () => import('../../../../../src/app/api/edge-profiles/[id]/route'),
    request: async (env) => {
      const id = made(env, 'edgeProfileId');
      return { ...(await sendJson('PATCH', `/api/edge-profiles/${id}`, { name: 'Money scan edge 2' })()), params: { id } };
    },
    expectStatus: 200,
    note: 'EZD-1617: rename a custom edge profile; 200 { profile } (no money)',
  },
  {
    order: 1723,
    file: `${API}edge-profiles/[id]/route.ts`,
    method: 'DELETE',
    load: () => import('../../../../../src/app/api/edge-profiles/[id]/route'),
    request: async (env) => {
      const id = made(env, 'edgeProfileId');
      return { request: new Request(`${BASE}/api/edge-profiles/${id}`, { method: 'DELETE' }), params: { id } };
    },
    expectStatus: 204,
    note: 'EZD-1617: remove a custom edge profile no top offers; 204 (no body)',
  },
];
