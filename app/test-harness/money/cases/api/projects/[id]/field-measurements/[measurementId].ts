// EZD-1413: the money-scan case of api/projects/[id]/field-measurements/[measurementId]/route.ts. `order` is the run
// position across all case files (cases/index.ts sorts by it). Test-only.
import { randomUUID } from 'node:crypto';
import { API, BASE, JSON_HEADERS, type MoneyCaseEntry } from '../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2420,
    file: `${API}projects/[id]/field-measurements/[measurementId]/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../src/app/api/projects/[id]/field-measurements/[measurementId]/route'),
    request: async (env) => {
      const measurementId = randomUUID();
      return {
        request: new Request(`${BASE}/api/projects/${env.projectId}/field-measurements/${measurementId}`, {
          method: 'POST',
          headers: { ...JSON_HEADERS, 'x-ezdraft-membership': env.member.membershipId },
          body: JSON.stringify({ decision: 'reject', note: 'Keep the plan value.' }),
        }),
        params: { id: env.projectId, measurementId },
      };
    },
    expectStatus: 404,
    note: 'EZD-1413: Approve or Reject of a field measurement; 200 { status, conflicts? } or an error body (no money)',
  },
];
