// EZD-2074: the money-scan cases of api/projects/[id]/versions/[versionId]/revert/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, JSON_HEADERS, made, type MoneyCaseEntry } from '../../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1780,
    file: `${API}projects/[id]/versions/[versionId]/revert/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../../src/app/api/projects/[id]/versions/[versionId]/revert/route'),
    request: async (env) => {
      const versionId = made(env, 'thumbVersionId');
      return {
        request: new Request(
          `${BASE}/api/projects/${env.projectId}/versions/${versionId}/revert`,
          { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ lockEpoch: 0, label: 'Kept' }) },
        ),
        params: { id: env.projectId, versionId },
      };
    },
    expectStatus: 200,
    note: 'EZD-122: Revert with no holder at generation 0 (as a save); 200 { version: { id } } (no money)',
  },
];
