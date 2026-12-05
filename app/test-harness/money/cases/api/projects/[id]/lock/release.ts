// EZD-2074: the money-scan cases of api/projects/[id]/lock/release/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, JSON_HEADERS, type MoneyCaseEntry } from '../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2070,
    file: `${API}projects/[id]/lock/release/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../src/app/api/projects/[id]/lock/release/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/lock/release`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ reason: 'stop_editing' }),
      }),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-125: Stop editing; 200 { lock: { lockEpoch } } (no money)',
  },
];
