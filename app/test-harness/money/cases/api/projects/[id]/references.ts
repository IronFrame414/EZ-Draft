// EZD-2074: the money-scan cases of api/projects/[id]/references/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { API, get, type MoneyCaseEntry, sendJson } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-901b: the project's references (none in the money project) and the files of a reference that is not there
  // (404). Answers are ids, statuses, units, layer names and colours, and signed links (no money).
  {
    order: 280,
    file: `${API}projects/[id]/references/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/references/route'),
    request: async (env) => ({
      ...(await get(`/api/projects/${env.projectId}/references`)()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-901b: reference rows and running conversions (no money)',
  },
  // EZD-922a: Upload DXF with a file that is not there (404). The answer is a job id (no money).
  {
    order: 2090,
    file: `${API}projects/[id]/references/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/projects/[id]/references/route'),
    request: async (env) => ({
      ...(await sendJson('POST', `/api/projects/${env.projectId}/references`, {
        sourceFileId: randomUUID(),
        revLabel: 'A',
      })()),
      params: { id: env.projectId },
    }),
    expectStatus: 404,
    note: 'EZD-922a: no such file in the money project, so not found (no money)',
  },
];
