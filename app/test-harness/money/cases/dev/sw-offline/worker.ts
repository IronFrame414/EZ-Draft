// EZD-2074: the money-scan cases of dev/sw-offline/worker/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { get, type MoneyCaseEntry } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1470,
    file: 'app/src/app/dev/sw-offline/worker/route.ts',
    method: 'GET',
    load: () => import('../../../../../src/app/dev/sw-offline/worker/route'),
    request: get('/dev/sw-offline/worker'),
    expectStatus: 200,
  },
];
