// EZD-2074: the money-scan cases of api/projects/[id]/source-files/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, field, get, type MoneyCaseEntry, sendJson } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-301: the Upload step's routes. Start a PDF original, put its bytes, complete it, then start the import
  // with it. No money field in any answer (source_file view columns and ids only).
  {
    order: 200,
    file: `${API}projects/[id]/source-files/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/projects/[id]/source-files/route'),
    request: async (env) => ({
      ...(await sendJson('POST', `/api/projects/${env.projectId}/source-files`, {
        kind: 'pdf',
        originalName: 'plan.pdf',
        contentType: 'application/pdf',
        size: 100,
      })()),
      params: { id: env.projectId },
    }),
    expectStatus: 201,
    after: (body, env) => {
      env.created.set('uploadStepFileId', field(body, 'sourceFile', 'id'));
      env.created.set('uploadStepPath', field(body, 'sourceFile', 'storagePath'));
    },
    note: 'EZD-301: source_file view and signed upload (no money)',
  },
  // EZD-304: the scale of the PDF uploaded above (kind pdf, finished): the project's PDFs, then set and read its
  // scale. Answers are source_file ids, names, the calibration and a signed link (no money).
  {
    order: 270,
    file: `${API}projects/[id]/source-files/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/source-files/route'),
    request: async (env) => ({
      ...(await get(`/api/projects/${env.projectId}/source-files`)()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-304: the project PDFs with their scale (no money)',
  },
];
