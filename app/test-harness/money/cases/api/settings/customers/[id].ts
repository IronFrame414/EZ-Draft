// EZD-2074: the money-scan cases of api/settings/customers/[id]/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { ANN_EDIT, API, made, type MoneyCaseEntry, sendJson } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 590,
    file: `${API}settings/customers/[id]/route.ts`,
    method: 'PATCH',
    load: () => import('../../../../../../src/app/api/settings/customers/[id]/route'),
    request: async (env) => {
      const id = made(env, 'customerId');
      return {
        ...(await sendJson('PATCH', `/api/settings/customers/${id}`, ANN_EDIT)()),
        params: { id },
      };
    },
    expectStatus: 200,
  },
];
