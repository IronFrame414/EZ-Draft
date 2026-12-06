// EZD-2074: the money-scan cases of api/projects/[id]/lock/request/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, type MoneyCaseEntry } from '../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2040,
    file: `${API}projects/[id]/lock/request/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../src/app/api/projects/[id]/lock/request/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/lock/request`, {
        method: 'POST',
      }),
      params: { id: env.projectId },
    }),
    expectStatus: 409,
    note: 'EZD-125: the holder asking to edit; 409 own_lock (no money)',
  },
  {
    order: 2050,
    file: `${API}projects/[id]/lock/request/route.ts`,
    method: 'DELETE',
    load: () => import('../../../../../../../src/app/api/projects/[id]/lock/request/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/lock/request`, {
        method: 'DELETE',
      }),
      params: { id: env.projectId },
    }),
    expectStatus: 404,
    note: 'EZD-125: Cancel with no pending request; 404 request_not_found (no money)',
  },
];
