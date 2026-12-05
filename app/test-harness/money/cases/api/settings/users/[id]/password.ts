// EZD-2074: the money-scan cases of api/settings/users/[id]/password/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { API, BASE, type MoneyCaseEntry } from '../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-105b: the Owner-set password, aimed at a membership id no company has, so no password changes.
  {
    order: 1190,
    file: `${API}settings/users/[id]/password/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../src/app/api/settings/users/[id]/password/route'),
    request: async () => {
      const id = randomUUID();
      return {
        request: new Request(`${BASE}/api/settings/users/${id}/password`, { method: 'POST' }),
        params: { id },
      };
    },
    expectStatus: 403,
    note: 'EZD-105b: the harness member has no Owner preset; 403 permission_denied (no money)',
  },
];
