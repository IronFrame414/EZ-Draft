// EZD-2074: the money-scan cases of api/projects/[id]/notes/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-714: the notes the project's set prints (general notes for its type and its profile's required notes).
  {
    order: 960,
    file: `${API}projects/[id]/notes/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/notes/route'),
    request: async (env) => ({
      ...(await get(`/api/projects/${env.projectId}/notes`)()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-714: the set notes; 200 { general, required } (no money)',
  },
];
