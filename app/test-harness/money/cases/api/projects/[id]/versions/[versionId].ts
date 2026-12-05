// EZD-2074: the money-scan cases of api/projects/[id]/versions/[versionId]/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, made, type MoneyCaseEntry } from '../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1760,
    file: `${API}projects/[id]/versions/[versionId]/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../../src/app/api/projects/[id]/versions/[versionId]/route'),
    request: async (env) => {
      const versionId = made(env, 'thumbVersionId');
      return {
        request: new Request(`${BASE}/api/projects/${env.projectId}/versions/${versionId}`),
        params: { id: env.projectId, versionId },
      };
    },
    expectStatus: 200,
    note: 'EZD-122: one version read-only; 200 { version, invalid } (no money)',
  },
];
