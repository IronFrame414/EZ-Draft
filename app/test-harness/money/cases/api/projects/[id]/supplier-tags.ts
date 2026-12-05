// EZD-2074: the money-scan cases of api/projects/[id]/supplier-tags/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { API, get, type MoneyCaseEntry, sendJson } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-917: supplier cabinet tags. The list opens a supplier file (a cost file), so a member without See company costs
  // is refused (403, no body); a file, tag or box that is not there is 404. The answers are tag codes, points, statuses
  // and box ids, and a signed image link (no money).
  {
    order: 350,
    file: `${API}projects/[id]/supplier-tags/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/supplier-tags/route'),
    request: async (env) => ({
      ...(await get(`/api/projects/${env.projectId}/supplier-tags?file=${randomUUID()}`)()),
      params: { id: env.projectId },
    }),
    expectStatus: 404,
    expectStatusWithout: { permission: 'see_company_costs', status: 403 },
    note: 'EZD-917: no supplier file in the money project, so not found (no money)',
  },
  {
    order: 360,
    file: `${API}projects/[id]/supplier-tags/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/projects/[id]/supplier-tags/route'),
    request: async (env) => ({
      ...(await sendJson('POST', `/api/projects/${env.projectId}/supplier-tags`, {
        sourceFileId: randomUUID(),
        view: 1,
        x: 0.5,
        y: 0.5,
        code: 'B24',
        lockEpoch: 0,
      })()),
      params: { id: env.projectId },
    }),
    expectStatus: 404,
    expectStatusWithout: { permission: 'see_company_costs', status: 403 },
    note: 'EZD-917: a tag on a supplier file that is not there; 404 (no money)',
  },
];
