// EZD-2074: the money-scan cases of api/projects/[id]/versions/[versionId]/snapshot/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, JSON_HEADERS, made, type MoneyCaseEntry } from '../../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1770,
    file: `${API}projects/[id]/versions/[versionId]/snapshot/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../../src/app/api/projects/[id]/versions/[versionId]/snapshot/route'),
    request: async (env) => {
      const versionId = made(env, 'thumbVersionId');
      return {
        request: new Request(
          `${BASE}/api/projects/${env.projectId}/versions/${versionId}/snapshot`,
          { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ name: 'Kept' }) },
        ),
        params: { id: env.projectId, versionId },
      };
    },
    expectStatus: 200,
    note: 'EZD-122: Name snapshot; 200 { version: { id, label } } (no money)',
  },
];
