// EZD-2074: the money-scan cases of dev/captcha/stub/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { get, type MoneyCaseEntry } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1440,
    file: 'app/src/app/dev/captcha/stub/route.ts',
    method: 'GET',
    load: () => import('../../../../../src/app/dev/captcha/stub/route'),
    request: get('/dev/captcha/stub'),
    expectStatus: 200,
  },
];
