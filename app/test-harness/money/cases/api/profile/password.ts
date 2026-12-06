// EZD-2074: the money-scan cases of api/profile/password/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, type MoneyCaseEntry, sendJson } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1510,
    file: `${API}profile/password/route.ts`,
    method: 'POST',
    load: () => import('../../../../../src/app/api/profile/password/route'),
    request: async (env) => {
      const { randomPassword } = await import('../../../../auth-users');
      const newPassword = await randomPassword(env.member.email);
      return sendJson('POST', '/api/profile/password', {
        mode: 'set',
        newPassword,
        confirmPassword: newPassword,
      })();
    },
    expectStatus: 200,
    note: 'set mode on a fresh session (EZD-108 T8); last, because it gives the member a password',
  },
];
