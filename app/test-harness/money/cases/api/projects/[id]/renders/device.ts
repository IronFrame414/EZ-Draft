// EZD-1105: the money-scan case of api/projects/[id]/renders/device/route.ts (Render on this device). The start makes
// one running device render (Photoreal at $0.00, set by the database) and answers its id, number and the signed upload
// for its full.png; it sends no cost. Test-only.
import { API, type MoneyCaseEntry, sendJson } from '../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2275,
    file: `${API}projects/[id]/renders/device/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../src/app/api/projects/[id]/renders/device/route'),
    request: async (env) => ({
      ...(await sendJson('POST', `/api/projects/${env.projectId}/renders/device`, {
        step: 'start',
        cameraViewId: null,
        designOptionId: null,
        style: 'Daylight',
        inputs: { camera: null },
        visibleObjectIds: [],
      })()),
      params: { id: env.projectId },
    }),
    expectStatus: 201,
    note: 'EZD-1105: Render on this device start; 201 { render: { id, renderNo, upload } } (no money)',
  },
];
