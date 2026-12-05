// EZD-2074: the money-scan cases of api/settings/libraries/[id]/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, made, type MoneyCaseEntry, sendJson } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 770,
    file: `${API}settings/libraries/[id]/route.ts`,
    method: 'PATCH',
    load: () => import('../../../../../../src/app/api/settings/libraries/[id]/route'),
    request: async (env) => {
      const id = made(env, 'libraryItemId');
      return {
        ...(await sendJson('PATCH', `/api/settings/libraries/${id}`, {
          name: 'GFCI',
          meaning: 'Ground-fault circuit interrupter outlet',
        })()),
        params: { id },
      };
    },
    expectStatus: 200,
  },
  {
    order: 780,
    file: `${API}settings/libraries/[id]/route.ts`,
    method: 'DELETE',
    load: () => import('../../../../../../src/app/api/settings/libraries/[id]/route'),
    request: async (env) => {
      const id = made(env, 'libraryItemId');
      return {
        request: new Request(`${BASE}/api/settings/libraries/${id}`, { method: 'DELETE' }),
        params: { id },
      };
    },
    expectStatus: 200,
  },
];
