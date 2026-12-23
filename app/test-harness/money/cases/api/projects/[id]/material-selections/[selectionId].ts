// EZD-3124: the money-scan cases of api/projects/[id]/material-selections/[selectionId]/route.ts. They use the
// selection the material-selections POST case made (order 2500). Test-only.
import { API, get, made, type MoneyCaseEntry, sendJson } from '../../../../../route-cases';
import { TILE } from '../material-selections';

const load = () =>
  import('../../../../../../../src/app/api/projects/[id]/material-selections/[selectionId]/route');
const FILE = `${API}projects/[id]/material-selections/[selectionId]/route.ts`;

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2520,
    file: FILE,
    method: 'GET',
    load,
    request: async (env) => {
      const selectionId = made(env, 'materialSelectionId');
      return {
        ...(await get(`/api/projects/${env.projectId}/material-selections/${selectionId}`)()),
        params: { id: env.projectId, selectionId },
      };
    },
    expectStatus: 200,
    note: 'EZD-3124: one material selection; 200 { selection } (no money)',
  },
  {
    order: 2530,
    file: FILE,
    method: 'PATCH',
    load,
    request: async (env) => {
      const selectionId = made(env, 'materialSelectionId');
      return {
        ...(await sendJson(
          'PATCH',
          `/api/projects/${env.projectId}/material-selections/${selectionId}`,
          { ...TILE, data: { ...TILE.data, pattern: 'herringbone' } },
        )()),
        params: { id: env.projectId, selectionId },
      };
    },
    expectStatus: 200,
    note: 'EZD-3124: replace a material selection; 200 { selection } (no money)',
  },
  {
    order: 2540,
    file: FILE,
    method: 'DELETE',
    load,
    request: async (env) => {
      const selectionId = made(env, 'materialSelectionId');
      return {
        ...(await sendJson(
          'DELETE',
          `/api/projects/${env.projectId}/material-selections/${selectionId}`,
          {},
        )()),
        params: { id: env.projectId, selectionId },
      };
    },
    expectStatus: 200,
    note: 'EZD-3124: delete a material selection; 200 (no money)',
  },
];
