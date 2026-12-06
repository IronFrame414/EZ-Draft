// EZD-2074: the money-scan cases of api/settings/roles/[id]/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { API, BASE, type MoneyCaseEntry, sendJson } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  ...(['PATCH', 'DELETE'] as const).map((method): MoneyCaseEntry => ({
    order: 1150,
    file: `${API}settings/roles/[id]/route.ts`,
    method,
    load: () => import('../../../../../../src/app/api/settings/roles/[id]/route'),
    request: async () => {
      const id = randomUUID();
      const path = `/api/settings/roles/${id}`;
      const made =
        method === 'PATCH'
          ? await sendJson('PATCH', path, { name: 'Walk', grantedKeys: [] })()
          : { request: new Request(`${BASE}${path}`, { method: 'DELETE' }) };
      return { ...made, params: { id } };
    },
    expectStatus: 404,
    note: 'EZD-107: unknown role; 404 role_not_found (no money)',
  })),
];
