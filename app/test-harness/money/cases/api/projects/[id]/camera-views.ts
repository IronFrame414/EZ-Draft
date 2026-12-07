// EZD-1006: the money-scan cases of api/projects/[id]/camera-views/route.ts (saved 3D views: camera, name and a
// thumbnail link; no money). The POST sets env.created viewId for the [viewId] cases that run after it. Test-only.
import { API, field, get, type MoneyCaseEntry, sendJson } from '../../../../route-cases';

export const CAMERA = {
  mode: 'orbit',
  position: [120, -240, 96],
  target: [120, 96, 48],
  up: [0, 0, 1],
  fov: 50,
  halfHeight: null,
  eyeHeight: null,
};

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2100,
    file: `${API}projects/[id]/camera-views/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/projects/[id]/camera-views/route'),
    request: async (env) => ({
      ...(await sendJson('POST', `/api/projects/${env.projectId}/camera-views`, {
        name: 'Money scan view',
        camera: CAMERA,
        thumbnail: null,
      })()),
      params: { id: env.projectId },
    }),
    expectStatus: 201,
    after: (body, env) => env.created.set('cameraViewId', field(body, 'view', 'id')),
    note: 'EZD-1006: Save view; 201 { view } (no money)',
  },
  {
    order: 2110,
    file: `${API}projects/[id]/camera-views/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/camera-views/route'),
    request: async (env) => ({
      ...(await get(`/api/projects/${env.projectId}/camera-views`)()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-1006: the saved views; 200 { views } (no money)',
  },
];
