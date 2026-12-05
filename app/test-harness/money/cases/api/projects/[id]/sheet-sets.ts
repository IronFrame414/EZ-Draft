// EZD-2074: the money-scan cases of api/projects/[id]/sheet-sets/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-726: the set selector query (the project's permit and client sets with their sheets).
  {
    order: 920,
    file: `${API}projects/[id]/sheet-sets/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/sheet-sets/route'),
    request: async (env) => ({
      ...(await get(`/api/projects/${env.projectId}/sheet-sets`)()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-726: the sets and their sheets; 200 { sets } (no money)',
  },
];
