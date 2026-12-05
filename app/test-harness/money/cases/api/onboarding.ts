// EZD-2074: the money-scan cases of api/onboarding/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, type MoneyCaseEntry, sendJson } from '../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-1713: finishing an onboarding step for a company that has none changes nothing; the answer is the step only.
  {
    order: 1370,
    file: `${API}onboarding/route.ts`,
    method: 'POST',
    load: () => import('../../../../src/app/api/onboarding/route'),
    request: sendJson('POST', '/api/onboarding', { step: 'company' }),
    expectStatus: 200,
    note: 'EZD-1713: { step } only (no money)',
  },
];
