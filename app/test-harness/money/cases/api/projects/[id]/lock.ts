// EZD-2074: the money-scan cases of api/projects/[id]/lock/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, JSON_HEADERS, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-125 (Q-0697): the edit lock routes, last, so no earlier case's save at epoch 0 meets a held lock.
  {
    order: 2020,
    file: `${API}projects/[id]/lock/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/lock/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/lock`),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-125: the lock read; 200 { lock } (holder id and name, no money)',
  },
  {
    order: 2030,
    file: `${API}projects/[id]/lock/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/projects/[id]/lock/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/lock`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ deviceId: 'money-case' }),
      }),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-125: Start editing; 200 { lock: { lockEpoch, since } } (no money)',
  },
];
