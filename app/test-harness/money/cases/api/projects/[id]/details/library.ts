// EZD-2074: the money-scan cases of api/projects/[id]/details/library/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { newDetailData } from '@ezdraft/geometry';
import { API, type MoneyCaseEntry, sendJson } from '../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-814: Save to company library (Edit catalog) makes a library row; the library read returns it with its content.
  {
    order: 940,
    file: `${API}projects/[id]/details/library/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../src/app/api/projects/[id]/details/library/route'),
    request: async (env) => ({
      ...(await sendJson('POST', `/api/projects/${env.projectId}/details/library`, {
        data: newDetailData({
          number: 1,
          title: 'Shower curb',
          scale: '1-1/2',
          start: 'blank',
          layerId: randomUUID(),
          layerName: 'Layer 1',
        }),
      })()),
      params: { id: env.projectId },
    }),
    expectStatus: 201,
    expectStatusWithout: { permission: 'edit_catalog', status: 403 },
    note: 'EZD-814: a project detail saved to the company library; 201 { detail } (no money)',
  },
];
