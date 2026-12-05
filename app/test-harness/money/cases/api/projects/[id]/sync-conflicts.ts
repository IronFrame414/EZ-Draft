// EZD-2074: the money-scan cases of api/projects/[id]/sync-conflicts/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { API, BASE, JSON_HEADERS, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2000,
    file: `${API}projects/[id]/sync-conflicts/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/projects/[id]/sync-conflicts/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/sync-conflicts`, {
        method: 'POST',
        headers: { ...JSON_HEADERS, 'x-ezdraft-membership': env.member.membershipId },
        body: JSON.stringify({
          changes: [
            {
              id: randomUUID(),
              baseSeq: 0,
              reason: 'conflict',
              deleted: false,
              type: 'wall',
              schemaVersion: 3,
              data: { attributes: { number: 4 } },
            },
          ],
        }),
      }),
      params: { id: env.projectId },
    }),
    expectStatus: 201,
    after: (body, env) => {
      const ids = (body as { ids?: unknown }).ids;
      if (!Array.isArray(ids) || typeof ids[0] !== 'string') {
        throw new Error('response has no ids[0] string');
      }
      env.created.set('syncConflictId', ids[0]);
    },
    note: 'EZD-299a: records one refused change; 201 { ids, notificationId } (no money)',
  },
];
