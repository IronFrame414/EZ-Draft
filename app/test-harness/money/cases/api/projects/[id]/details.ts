// EZD-2074: the money-scan cases of api/projects/[id]/details/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-801: the detail editor's lists (the project's details, the next number, the company detail library).
  {
    order: 930,
    file: `${API}projects/[id]/details/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/details/route'),
    request: async (env) => ({
      ...(await get(`/api/projects/${env.projectId}/details`)()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-801: the detail lists; 200 { details, nextNumber, library } (no money)',
  },
];
