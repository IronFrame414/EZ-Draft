// EZD-2074: the money-scan cases of api/projects/[id]/assistant/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { API, BASE, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-5602 E4 (vault/plans/EZD-5602.md section 4): after the DELETE above, so the money user has no key.
  {
    order: 1500,
    file: `${API}projects/[id]/assistant/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/projects/[id]/assistant/route'),
    request: async (env) => {
      const form = new FormData();
      form.append(
        'request',
        JSON.stringify({
          prompt: 'Add a door',
          history: [],
          model: 'sonnet',
          floorId: randomUUID(),
          selectedIds: [],
        }),
      );
      return {
        request: new Request(`${BASE}/api/projects/${env.projectId}/assistant`, {
          method: 'POST',
          body: form,
        }),
        params: { id: env.projectId },
      };
    },
    expectStatus: 400,
    note: 'no key; the 200 body is EZD-5602 T15',
  },
];
