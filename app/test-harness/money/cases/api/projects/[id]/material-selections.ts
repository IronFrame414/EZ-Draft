// EZD-3124: the money-scan cases of api/projects/[id]/material-selections/route.ts (typed material selections: kind,
// name and the kind's values; the table has no cost or price). The POST sets env.created materialSelectionId for the
// [selectionId] cases that run after it. Test-only.
import { API, field, get, made, type MoneyCaseEntry, sendJson } from '../../../../route-cases';

export const TILE = {
  kind: 'tile_plank',
  name: 'Money scan tile',
  data: {
    imagePath: null,
    width: 12,
    length: 24,
    pattern: 'offset',
    groutWidth: 0.125,
    groutColor: '#808080',
  },
};

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2500,
    file: `${API}projects/[id]/material-selections/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/projects/[id]/material-selections/route'),
    request: async (env) => ({
      ...(await sendJson('POST', `/api/projects/${env.projectId}/material-selections`, TILE)()),
      params: { id: env.projectId },
    }),
    expectStatus: 201,
    after: (body, env) => env.created.set('materialSelectionId', field(body, 'selection', 'id')),
    note: 'EZD-3124: new material selection; 201 { selection } (no money)',
  },
  {
    order: 2510,
    file: `${API}projects/[id]/material-selections/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/material-selections/route'),
    request: async (env) => ({
      ...(await get(`/api/projects/${env.projectId}/material-selections`)()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-3124: the project selections; 200 { selections } (no money)',
  },
  {
    order: 2524,
    file: `${API}projects/[id]/material-selections/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/projects/[id]/material-selections/route'),
    request: async (env) => ({
      ...(await sendJson('POST', `/api/projects/${env.projectId}/material-selections`, {
        sourceSelectionId: made(env, 'companySelectionId'),
      })()),
      params: { id: env.projectId },
    }),
    expectStatus: 201,
    note: 'EZD-3131: choose a company selection in the project (the company row of order 2521); 201 { selection }',
  },
];
