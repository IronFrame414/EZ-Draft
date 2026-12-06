// EZD-1006: the money-scan cases of api/projects/[id]/camera-views/[viewId]/route.ts. They use the view the
// camera-views POST case made (order 2100). Test-only.
import { API, made, type MoneyCaseEntry, sendJson } from '../../../../../route-cases';
import { CAMERA } from '../camera-views';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2120,
    file: `${API}projects/[id]/camera-views/[viewId]/route.ts`,
    method: 'PATCH',
    load: () =>
      import('../../../../../../../src/app/api/projects/[id]/camera-views/[viewId]/route'),
    request: async (env) => {
      const viewId = made(env, 'cameraViewId');
      return {
        ...(await sendJson('PATCH', `/api/projects/${env.projectId}/camera-views/${viewId}`, {
          camera: { ...CAMERA, fov: 40 },
          thumbnail: null,
        })()),
        params: { id: env.projectId, viewId },
      };
    },
    expectStatus: 200,
    note: 'EZD-1006: Update to current view; 200 { view } (no money)',
  },
  {
    order: 2130,
    file: `${API}projects/[id]/camera-views/[viewId]/route.ts`,
    method: 'DELETE',
    load: () =>
      import('../../../../../../../src/app/api/projects/[id]/camera-views/[viewId]/route'),
    request: async (env) => {
      const viewId = made(env, 'cameraViewId');
      return {
        ...(await sendJson(
          'DELETE',
          `/api/projects/${env.projectId}/camera-views/${viewId}`,
          {},
        )()),
        params: { id: env.projectId, viewId },
      };
    },
    expectStatus: 200,
    note: 'EZD-1006: delete a saved view; 200 (no money)',
  },
];
