// EZD-2074: the money-scan cases of api/dev/storage/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, field, type MoneyCaseEntry, sendJson } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 180,
    file: `${API}dev/storage/route.ts`,
    method: 'POST',
    load: () => import('../../../../../src/app/api/dev/storage/route'),
    request: async (env) =>
      sendJson('POST', '/api/dev/storage', {
        projectId: env.projectId,
        kind: 'pdf',
        originalName: 'plan.pdf',
        contentType: 'application/pdf',
        size: 100,
      })(),
    expectStatus: 201,
    after: (body, env) => {
      env.created.set('sourceFileId', field(body, 'sourceFile', 'id'));
      env.created.set('storagePath', field(body, 'sourceFile', 'storagePath'));
    },
  },
];
