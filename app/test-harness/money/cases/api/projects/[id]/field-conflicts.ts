// EZD-1414: the money-scan case of api/projects/[id]/field-conflicts/route.ts. `order` is the run position across
// all case files (cases/index.ts sorts by it). Test-only.
import { API, BASE, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2421,
    file: `${API}projects/[id]/field-conflicts/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/field-conflicts/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/field-conflicts`, {
        headers: { 'x-ezdraft-membership': env.member.membershipId },
      }),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-1414: the Field conflicts list read; lengths, names and places only (no money)',
  },
];
