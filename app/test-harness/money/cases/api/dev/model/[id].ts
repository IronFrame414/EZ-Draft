// EZD-2074: the money-scan cases of api/dev/model/[id]/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 560,
    file: `${API}dev/model/[id]/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/dev/model/[id]/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/dev/model/${env.projectId}`, { method: 'GET' }),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-120d: the checkpoint count; 200 { checkpoints } (no money)',
  },
];
