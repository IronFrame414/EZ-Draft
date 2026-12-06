// EZD-2074: the money-scan cases of api/projects/[id]/markups/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { API, get, type MoneyCaseEntry, sendJson } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-907: the markup of a reference that is not there, and a markup that is not there (404). The answers are
  // markup shapes, text and pin numbers (no money).
  {
    order: 310,
    file: `${API}projects/[id]/markups/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/markups/route'),
    request: async (env) => ({
      ...(await get(`/api/projects/${env.projectId}/markups?reference=${randomUUID()}`)()),
      params: { id: env.projectId },
    }),
    expectStatus: 404,
    note: 'EZD-907: no reference in the money project, so not found (no money)',
  },
  {
    order: 320,
    file: `${API}projects/[id]/markups/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/projects/[id]/markups/route'),
    request: async (env) => ({
      ...(await sendJson('POST', `/api/projects/${env.projectId}/markups`, {
        referenceId: randomUUID(),
        kind: 'comment',
        geometry: { at: { x: 0, y: 0 } },
        text: 'Check',
        lockEpoch: null,
      })()),
      params: { id: env.projectId },
    }),
    expectStatus: 404,
    note: 'EZD-907: a comment on a reference that is not there; 404 (no money)',
  },
];
