// EZD-2074: the money-scan cases of api/projects/[id]/markups/[markupId]/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { API, type MoneyCaseEntry, sendJson } from '../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 330,
    file: `${API}projects/[id]/markups/[markupId]/route.ts`,
    method: 'DELETE',
    load: () => import('../../../../../../../src/app/api/projects/[id]/markups/[markupId]/route'),
    request: async (env) => {
      const markupId = randomUUID();
      return {
        ...(await sendJson('DELETE', `/api/projects/${env.projectId}/markups/${markupId}`, {
          lockEpoch: null,
        })()),
        params: { id: env.projectId, markupId },
      };
    },
    expectStatus: 404,
    note: 'EZD-907: a markup that is not there; 404 (no money)',
  },
  {
    order: 340,
    file: `${API}projects/[id]/markups/[markupId]/route.ts`,
    method: 'PATCH',
    load: () => import('../../../../../../../src/app/api/projects/[id]/markups/[markupId]/route'),
    request: async (env) => {
      const markupId = randomUUID();
      return {
        ...(await sendJson('PATCH', `/api/projects/${env.projectId}/markups/${markupId}`, {
          text: 'Check',
        })()),
        params: { id: env.projectId, markupId },
      };
    },
    expectStatus: 404,
    note: 'EZD-907: Edit on a markup that is not there; 404 (no money)',
  },
];
