// EZD-1010: the money-scan case of api/projects/[id]/design-options/cost-lines/copy/route.ts (Duplicate option copies
// an option's cost lines; the answer is {} with no money). It copies the option the cost-lines PUT case made. Test-only.
import { API, type MoneyCaseEntry, sendJson } from '../../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2220,
    file: `${API}projects/[id]/design-options/cost-lines/copy/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../../src/app/api/projects/[id]/design-options/cost-lines/copy/route'),
    request: async (env) => ({
      ...(await sendJson('POST', `/api/projects/${env.projectId}/design-options/cost-lines/copy`, {
        from: '80000000-0000-4000-8000-0000000010b0',
        to: crypto.randomUUID(),
      })()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-1010: Duplicate option copies the cost lines; 200 {} (no money)',
  },
];
