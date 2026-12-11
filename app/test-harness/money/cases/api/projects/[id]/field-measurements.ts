// EZD-1413: the money-scan case of api/projects/[id]/field-measurements/route.ts. `order` is the run position across
// all case files (cases/index.ts sorts by it). Test-only.
import { API, BASE, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2419,
    file: `${API}projects/[id]/field-measurements/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/field-measurements/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/field-measurements`, {
        headers: { 'x-ezdraft-membership': env.member.membershipId },
      }),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-1413: the field measurements review read; lengths, names and statuses only (no money)',
  },
];
