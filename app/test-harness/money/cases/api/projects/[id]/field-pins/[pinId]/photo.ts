// EZD-1410: the money-scan case of api/projects/[id]/field-pins/[pinId]/photo/route.ts. `order` is the run position
// across all case files (cases/index.ts sorts by it). Test-only.
import { randomUUID } from 'node:crypto';
import { API, BASE, type MoneyCaseEntry } from '../../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2418,
    file: `${API}projects/[id]/field-pins/[pinId]/photo/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../../../src/app/api/projects/[id]/field-pins/[pinId]/photo/route'),
    request: async (env) => {
      const pinId = randomUUID();
      return {
        request: new Request(`${BASE}/api/projects/${env.projectId}/field-pins/${pinId}/photo`, {
          headers: { 'x-ezdraft-membership': env.member.membershipId },
        }),
        params: { id: env.projectId, pinId },
      };
    },
    expectStatus: 404,
    note: 'EZD-1410: a photo pin photo; 302 to a signed link or 404 pin_not_found, empty or error body (no money)',
  },
];
