// EZD-1414: the money-scan case of api/projects/[id]/field-conflicts/[pinId]/route.ts. `order` is the run position
// across all case files (cases/index.ts sorts by it). Test-only.
import { randomUUID } from 'node:crypto';
import { API, BASE, type MoneyCaseEntry } from '../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2422,
    file: `${API}projects/[id]/field-conflicts/[pinId]/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../src/app/api/projects/[id]/field-conflicts/[pinId]/route'),
    request: async (env) => {
      const pinId = randomUUID();
      return {
        request: new Request(`${BASE}/api/projects/${env.projectId}/field-conflicts/${pinId}`, {
          method: 'POST',
          headers: { 'x-ezdraft-membership': env.member.membershipId },
        }),
        params: { id: env.projectId, pinId },
      };
    },
    expectStatus: 404,
    note: 'EZD-1414: Mark resolved on a field conflict; 200 { status } or an error body (no money)',
  },
];
