// EZD-1206: the money-scan case of api/projects/[id]/option-snapshots/route.ts (POST): option A's two layout snapshots
// uploaded before a send; 201 { uploadId }, no money. Test-only.
import { API, BASE, type MoneyCaseEntry } from '../../../../route-cases';

// A JPEG's start of image marker and a few bytes: the route checks the type, not the picture.
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2322,
    file: `${API}projects/[id]/option-snapshots/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/projects/[id]/option-snapshots/route'),
    request: async (env) => {
      const form = new FormData();
      form.append('A-1600', new Blob([JPEG], { type: 'image/jpeg' }), 'A-1600.jpg');
      form.append('A-400', new Blob([JPEG], { type: 'image/jpeg' }), 'A-400.jpg');
      return {
        request: new Request(`${BASE}/api/projects/${env.projectId}/option-snapshots`, { method: 'POST', body: form }),
        params: { id: env.projectId },
      };
    },
    expectStatus: 201,
    note: 'EZD-1206: option snapshots uploaded; 201 { uploadId } (no money)',
  },
];
