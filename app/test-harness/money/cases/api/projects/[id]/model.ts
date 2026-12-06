// EZD-2074: the money-scan cases of api/projects/[id]/model/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1930,
    file: `${API}projects/[id]/model/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/model/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/model`, { method: 'GET' }),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-120b: the project and its objects; 200 ModelLoad (no money)',
  },
];
