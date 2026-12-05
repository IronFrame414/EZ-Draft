// EZD-2074: the money-scan cases of api/projects/[id]/versions/[versionId]/thumbnail/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, field, made, type MoneyCaseEntry } from '../../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1580,
    file: `${API}projects/[id]/versions/[versionId]/thumbnail/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../../src/app/api/projects/[id]/versions/[versionId]/thumbnail/route'),
    request: async (env) => {
      const versionId = made(env, 'thumbVersionId');
      return {
        request: new Request(
          `${BASE}/api/projects/${env.projectId}/versions/${versionId}/thumbnail`,
          { method: 'POST' },
        ),
        params: { id: env.projectId, versionId },
      };
    },
    expectStatus: 200,
    after: (body, env) => {
      env.created.set('thumbUpload', JSON.stringify((body as { upload: unknown }).upload));
      env.created.set('thumbPath', field(body, 'upload', 'path'));
    },
    note: 'EZD-224: signs one thumbnail upload; 200 { upload } (no money)',
  },
];
