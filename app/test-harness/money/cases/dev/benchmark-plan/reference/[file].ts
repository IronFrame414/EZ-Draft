// EZD-2074: the money-scan cases of dev/benchmark-plan/reference/[file]/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { get, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-901b: the benchmark page's reference files; a name that is no file is refused before any conversion.
  {
    order: 1460,
    file: 'app/src/app/dev/benchmark-plan/reference/[file]/route.ts',
    method: 'GET',
    load: () => import('../../../../../../src/app/dev/benchmark-plan/reference/[file]/route'),
    request: async () => ({
      ...(await get('/dev/benchmark-plan/reference/nope')()),
      params: { file: 'nope' },
    }),
    expectStatus: 404,
    note: 'EZD-901b: dev only, layer geometry of a generated drawing (no money)',
  },
];
