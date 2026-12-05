// EZD-2074: the money-scan cases of api/projects/[id]/supplier-tags/lock/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, type MoneyCaseEntry, sendJson } from '../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-917: the Supplier markup screen's lock route, here as a release of an epoch nobody holds, so no later case's
  // save meets a held lock; 200 { released: false } (no money).
  {
    order: 380,
    file: `${API}projects/[id]/supplier-tags/lock/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../src/app/api/projects/[id]/supplier-tags/lock/route'),
    request: async (env) => ({
      ...(await sendJson('POST', `/api/projects/${env.projectId}/supplier-tags/lock`, { release: 999999 })()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-917: release of a lock not held; 200 { released: false } (no money)',
  },
];
