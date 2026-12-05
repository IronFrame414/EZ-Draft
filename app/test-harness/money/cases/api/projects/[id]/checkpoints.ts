// EZD-2074: the money-scan cases of api/projects/[id]/checkpoints/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, field, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1570,
    file: `${API}projects/[id]/checkpoints/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/projects/[id]/checkpoints/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/checkpoints`, {
        method: 'POST',
      }),
      params: { id: env.projectId },
    }),
    expectStatus: 201,
    after: (body, env) => env.created.set('thumbVersionId', field(body, 'version', 'id')),
    note: 'EZD-120a: one checkpoint; 201 { version: { id } } (no money)',
  },
];
