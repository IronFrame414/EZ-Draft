// EZD-1106: the money-scan cases of api/projects/[id]/site-photos/route.ts (the Render tab's site photos: names, dates,
// "used as Before" and a display link; no money). The POST start writes a pending photo source_file and signs its two
// uploads. Test-only.
import { API, get, type MoneyCaseEntry, sendJson } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2120,
    file: `${API}projects/[id]/site-photos/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/projects/[id]/site-photos/route'),
    request: async (env) => ({
      ...(await sendJson('POST', `/api/projects/${env.projectId}/site-photos`, {
        step: 'start',
        originalName: 'IMG_2041.HEIC',
        contentType: 'image/heic',
        size: 1024,
      })()),
      params: { id: env.projectId },
    }),
    expectStatus: 201,
    note: 'EZD-1106: a site photo start; 201 { sourceFile, upload, displayUpload } (no money)',
  },
  {
    order: 2130,
    file: `${API}projects/[id]/site-photos/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/site-photos/route'),
    request: async (env) => ({
      ...(await get(`/api/projects/${env.projectId}/site-photos`)()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-1106: the site photos; 200 { photos, canUpload } (no money)',
  },
];
