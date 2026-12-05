// EZD-2074: the money-scan cases of dev/cloud-check/read/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { type MoneyCaseEntry } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1450,
    file: 'app/src/app/dev/cloud-check/read/route.ts',
    method: 'GET',
    load: () => import('../../../../../src/app/dev/cloud-check/read/route'),
    request: async () => ({
      request: new Request('http://127.0.0.1:3000/dev/cloud-check/read', {
        headers: { 'x-forwarded-for': '198.51.100.7' },
      }),
    }),
    expectStatus: 200,
  },
];
