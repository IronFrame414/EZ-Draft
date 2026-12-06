// EZD-2074: the money-scan cases of api/settings/users/invites/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { API, type MoneyCaseEntry, sendJson } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-105: the invite routes. POST sends an email that is not one (400 invalid_email, nothing written); the
  // [id] routes aim at a membership id no company has (404 member_not_found). No money field in any answer.
  {
    order: 1230,
    file: `${API}settings/users/invites/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/settings/users/invites/route'),
    request: sendJson('POST', '/api/settings/users/invites', {
      email: 'not-an-email',
      roleId: randomUUID(),
    }),
    expectStatus: 400,
    note: 'EZD-105: invalid email; 400 invalid_email (no money)',
  },
];
