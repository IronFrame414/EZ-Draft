// EZD-2074: the money-scan cases of api/projects/[id]/field-pack/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-1404: the phone field pack; a project with no issue answers pack null.
  {
    order: 970,
    file: `${API}projects/[id]/field-pack/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/field-pack/route'),
    request: async (env) => ({
      ...(await get(`/api/projects/${env.projectId}/field-pack`)()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-1404: the field pack; 200 { projectName, clientName, pack } (no money)',
  },
];
