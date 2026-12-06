// EZD-2074: the money-scan cases of api/settings/users/[id]/reactivate/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { API, BASE, type MoneyCaseEntry } from '../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  ...(['reactivate'] as const).map((kind): MoneyCaseEntry => ({
    order: 1180,
    file: `${API}settings/users/[id]/${kind}/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../src/app/api/settings/users/[id]/reactivate/route'),
    request: async () => {
      const id = randomUUID();
      return {
        request: new Request(`${BASE}/api/settings/users/${id}/${kind}`, { method: 'POST' }),
        params: { id },
      };
    },
    expectStatus: 404,
    note: 'EZD-106: unknown member; 404 member_not_found (no money)',
  })),
];
