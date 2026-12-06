// EZD-2074: the money-scan cases of api/settings/users/[id]/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { API, BASE, type MoneyCaseEntry, sendJson } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-106: the member writes, aimed at a membership id no company has, so the walk changes no member; the
  // function answers 404 member_not_found (no money field in any answer).
  ...(['PATCH', 'DELETE'] as const).map((method): MoneyCaseEntry => ({
    order: 1160,
    file: `${API}settings/users/[id]/route.ts`,
    method,
    load: () => import('../../../../../../src/app/api/settings/users/[id]/route'),
    request: async () => {
      const id = randomUUID();
      const path = `/api/settings/users/${id}`;
      const made =
        method === 'PATCH'
          ? await sendJson('PATCH', path, {
              roleId: randomUUID(),
              language: 'en',
              grantedKeys: [],
            })()
          : { request: new Request(`${BASE}${path}`, { method: 'DELETE' }) };
      return { ...made, params: { id } };
    },
    expectStatus: 404,
    note: 'EZD-106: unknown member; 404 member_not_found (no money)',
  })),
];
