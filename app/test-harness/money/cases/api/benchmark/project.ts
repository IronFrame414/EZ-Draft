// EZD-2074: the money-scan cases of api/benchmark/project/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, type MoneyCaseEntry } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1960,
    file: `${API}benchmark/project/route.ts`,
    method: 'POST',
    load: () => import('../../../../../src/app/api/benchmark/project/route'),
    request: async () => ({
      request: new Request(`${BASE}/api/benchmark/project`, { method: 'POST' }),
    }),
    expectStatus: 201,
    note: 'EZD-236: makes the benchmark project; 201 { project: { id } } (no money)',
  },
];
