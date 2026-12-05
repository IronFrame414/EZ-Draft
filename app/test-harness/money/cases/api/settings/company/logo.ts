// EZD-2074: the money-scan cases of api/settings/company/logo/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, field, type MoneyCaseEntry, PNG_100 } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1430,
    file: `${API}settings/company/logo/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/settings/company/logo/route'),
    request: async () => ({
      request: new Request(`${BASE}/api/settings/company/logo`, {
        method: 'POST',
        headers: { 'content-type': 'image/png' },
        body: PNG_100 as BodyInit,
      }),
    }),
    expectStatus: 200,
    after: (body, env) => env.created.set('logoPath', field(body, 'logo', 'path')),
  },
];
