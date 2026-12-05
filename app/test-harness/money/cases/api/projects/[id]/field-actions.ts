// EZD-2074: the money-scan cases of api/projects/[id]/field-actions/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { API, BASE, JSON_HEADERS, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1070,
    file: `${API}projects/[id]/field-actions/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/projects/[id]/field-actions/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/field-actions`, {
        method: 'POST',
        headers: { ...JSON_HEADERS, 'x-ezdraft-membership': env.member.membershipId },
        body: JSON.stringify({
          id: randomUUID(),
          deviceId: randomUUID(),
          kind: 'measurement',
          ops: { value: 144 },
          baseVersionId: null,
          queuedAt: Date.now(),
          photo: null,
        }),
      }),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-1402: records a queued field action; 200 { status, syncedAt } (no money)',
  },
];
