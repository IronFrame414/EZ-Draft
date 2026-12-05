// EZD-2074: the money-scan cases of api/source-files/[id]/scale/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, made, type MoneyCaseEntry, sendJson } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 460,
    file: `${API}source-files/[id]/scale/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/source-files/[id]/scale/route'),
    request: async (env) => {
      const id = made(env, 'uploadStepFileId');
      return {
        ...(await sendJson('POST', `/api/source-files/${id}/scale`, {
          scaleCalibration: { page: 1, a: [504, 300], b: [720, 300], lengthIn: 144 },
        })()),
        params: { id },
      };
    },
    expectStatus: 200,
    note: 'EZD-304: the PDF scale (no money)',
  },
  {
    order: 470,
    file: `${API}source-files/[id]/scale/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/source-files/[id]/scale/route'),
    request: async (env) => {
      const id = made(env, 'uploadStepFileId');
      return { request: new Request(`${BASE}/api/source-files/${id}/scale`), params: { id } };
    },
    expectStatus: 200,
    note: 'EZD-304: the PDF scale and a signed link (no money)',
  },
];
