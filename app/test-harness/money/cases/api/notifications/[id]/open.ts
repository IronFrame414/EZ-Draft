// EZD-2074: the money-scan cases of api/notifications/[id]/open/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, made, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 120,
    file: `${API}notifications/[id]/open/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/notifications/[id]/open/route'),
    request: async (env) => {
      const id = made(env, 'notificationId');
      return {
        request: new Request(`${BASE}/api/notifications/${id}/open`, { method: 'POST' }),
        params: { id },
      };
    },
    expectStatus: 200,
  },
];
