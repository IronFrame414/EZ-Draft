// EZD-2074: the money-scan cases of api/projects/[id]/phase-default/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, JSON_HEADERS, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1830,
    file: `${API}projects/[id]/phase-default/route.ts`,
    method: 'PUT',
    load: () => import('../../../../../../src/app/api/projects/[id]/phase-default/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/phase-default`, {
        method: 'PUT',
        headers: JSON_HEADERS,
        body: JSON.stringify({ phase: 'existing' }),
      }),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-214: the phase view; 200 { phase } (no money)',
  },
];
