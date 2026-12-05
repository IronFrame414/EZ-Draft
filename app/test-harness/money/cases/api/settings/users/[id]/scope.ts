// EZD-2074: the money-scan cases of api/settings/users/[id]/scope/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { API, BASE, type MoneyCaseEntry, sendJson } from '../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-129: Project access. The [id] routes aim at a membership id no company has (404 member_not_found), so
  // the walk changes no member; the picker's project choices and the wizard's Foreman candidates answer 200. No
  // money field in any answer.
  ...(['GET', 'PUT'] as const).map((method): MoneyCaseEntry => ({
    order: 1200,
    file: `${API}settings/users/[id]/scope/route.ts`,
    method,
    load: () => import('../../../../../../../src/app/api/settings/users/[id]/scope/route'),
    request: async () => {
      const id = randomUUID();
      const path = `/api/settings/users/${id}/scope`;
      const made =
        method === 'PUT'
          ? await sendJson('PUT', path, { scope: 'listed', projectIds: [] })()
          : { request: new Request(`${BASE}${path}`) };
      return { ...made, params: { id } };
    },
    expectStatus: 404,
    note: 'EZD-129: unknown member; 404 member_not_found (no money)',
  })),
];
