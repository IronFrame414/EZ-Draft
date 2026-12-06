// EZD-2074: the money-scan cases of api/catalog/read-screenshot/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, type MoneyCaseEntry } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 740,
    file: `${API}catalog/read-screenshot/route.ts`,
    method: 'POST',
    load: () => import('../../../../../src/app/api/catalog/read-screenshot/route'),
    request: async (env) => {
      const { default: sharp } = await import('sharp');
      const jpeg = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#808080' } })
        .jpeg()
        .toBuffer();
      const form = new FormData();
      form.set('projectId', env.projectId);
      form.set('screenshot', new Blob([new Uint8Array(jpeg)], { type: 'image/jpeg' }), 'screenshot.jpg');
      return { request: new Request(`${BASE}/api/catalog/read-screenshot`, { method: 'POST', body: form }) };
    },
    expectStatus: 202,
    note: 'EZD-1604: 202 { jobId } (no money)',
  },
];
