// EZD-1109: the money-scan cases of api/projects/[id]/renders/route.ts (the Render tab's Quality cards and Generate). GET
// sends the tiers the member may run with each tier's price per render only with See company costs; the POST start
// makes one pending, unqueued render (no guide or mask, so no upload is signed) and answers its id and number. Test-only.
import { API, get, type MoneyCaseEntry, sendJson } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2260,
    file: `${API}projects/[id]/renders/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/renders/route'),
    request: async (env) => ({
      ...(await get(`/api/projects/${env.projectId}/renders`)()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-1109: the Quality cards; 200 { tiers }, the price per render only with See company costs',
  },
  {
    order: 2270,
    file: `${API}projects/[id]/renders/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/projects/[id]/renders/route'),
    request: async (env) => ({
      ...(await sendJson('POST', `/api/projects/${env.projectId}/renders`, {
        step: 'start',
        tier: 'fast',
        count: 1,
        cameraViewId: null,
        sitePhotoId: null,
        designOptionId: null,
        style: 'Daylight',
        instructions: null,
        inputs: {
          style: 'Daylight',
          instructions: null,
          direct: { fromModel: true, taps: [], instruction: '', mask: null },
        },
        guide: false,
        mask: false,
      })()),
      params: { id: env.projectId },
    }),
    expectStatus: 201,
    note: 'EZD-1109: Generate start; 201 { renders: [{ id, renderNo }] } (no money)',
  },
];
