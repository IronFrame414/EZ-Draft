// EZD-2074: the money-scan cases of api/projects/[id]/field-measure/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, type MoneyCaseEntry, sendJson } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-1415: Field measure rooms; GET reads them (a new project: the Building alone), PUT saves an L-shaped room.
  {
    order: 1010,
    file: `${API}projects/[id]/field-measure/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/field-measure/route'),
    request: async (env) => ({
      ...(await get(`/api/projects/${env.projectId}/field-measure`)()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-1415: the field measure rooms; 200 { rooms } (no money)',
  },
  {
    order: 1020,
    file: `${API}projects/[id]/field-measure/route.ts`,
    method: 'PUT',
    load: () => import('../../../../../../src/app/api/projects/[id]/field-measure/route'),
    request: async (env) => ({
      ...(await sendJson('PUT', `/api/projects/${env.projectId}/field-measure`, {
        rooms: [
          {
            id: 'building',
            kind: 'building',
            name: 'Building',
            shape: 'l',
            corners: [],
            closed: true,
            lengths: [null, null, null, null, null, null],
            ceiling: null,
          },
        ],
      })()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-1415: saves the field measure rooms; 200 { status } (no money)',
  },
];
