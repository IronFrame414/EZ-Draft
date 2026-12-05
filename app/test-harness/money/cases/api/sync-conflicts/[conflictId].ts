// EZD-2074: the money-scan cases of api/sync-conflicts/[conflictId]/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, made, type MoneyCaseEntry } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2010,
    file: `${API}sync-conflicts/[conflictId]/route.ts`,
    method: 'DELETE',
    load: () => import('../../../../../src/app/api/sync-conflicts/[conflictId]/route'),
    request: async (env) => {
      const id = made(env, 'syncConflictId');
      return {
        request: new Request(`${BASE}/api/sync-conflicts/${id}`, { method: 'DELETE' }),
        params: { conflictId: id },
      };
    },
    expectStatus: 200,
    note: 'EZD-299a: removes that row; 200 { removed: true } (no money)',
  },
];
