// EZD-2074: the money-scan cases of api/projects/[id]/issue/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, type MoneyCaseEntry, sendJson } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-717: the permit set's issued revisions, and Issue (the bare project's checklist blocks it: 409 with the gate
  // ids). Revision numbers, times, version and job ids only (no money).
  {
    order: 250,
    file: `${API}projects/[id]/issue/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/issue/route'),
    request: async (env) => ({
      ...(await get(`/api/projects/${env.projectId}/issue`)()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-717: revisions, next number and canIssue (no money)',
  },
  {
    order: 260,
    file: `${API}projects/[id]/issue/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/projects/[id]/issue/route'),
    request: async (env) => ({
      ...(await sendJson('POST', `/api/projects/${env.projectId}/issue`, {})()),
      params: { id: env.projectId },
    }),
    expectStatus: 409,
    note: 'EZD-717: the checklist gate ids, or the revision number and ids (no money)',
  },
];
