// EZD-2116: the money-scan case of api/projects/[id]/field-tasks/[taskId]/photos/route.ts. `order` is the run position
// across all case files (cases/index.ts sorts by it). Test-only.
import { randomUUID } from 'node:crypto';
import { API, BASE, type MoneyCaseEntry } from '../../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2423,
    file: `${API}projects/[id]/field-tasks/[taskId]/photos/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../../../src/app/api/projects/[id]/field-tasks/[taskId]/photos/route'),
    request: async (env) => {
      const taskId = randomUUID();
      return {
        request: new Request(`${BASE}/api/projects/${env.projectId}/field-tasks/${taskId}/photos`, {
          headers: { 'x-ezdraft-membership': env.member.membershipId },
        }),
        params: { id: env.projectId, taskId },
      };
    },
    expectStatus: 404,
    note: 'EZD-2116: a field task photos; 200 { photos: [{ changeId, at, url }] }, 302 to a signed link or 404, (no money)',
  },
];
