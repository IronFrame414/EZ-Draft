// EZD-2074: the money-scan cases of api/settings/users/invites/[id]/resend/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { API, BASE, type MoneyCaseEntry } from '../../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1250,
    file: `${API}settings/users/invites/[id]/resend/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../../src/app/api/settings/users/invites/[id]/resend/route'),
    request: async () => {
      const id = randomUUID();
      return {
        request: new Request(`${BASE}/api/settings/users/invites/${id}/resend`, { method: 'POST' }),
        params: { id },
      };
    },
    expectStatus: 404,
    note: 'EZD-105: unknown invite; 404 member_not_found (no money)',
  },
];
