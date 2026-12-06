// EZD-2074: the money-scan cases of api/projects/[id]/field-actions/photo/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { API, BASE, JSON_HEADERS, type MoneyCaseEntry } from '../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-1402: the field action routes; the photo start signs an upload, the record takes a measurement.
  {
    order: 1060,
    file: `${API}projects/[id]/field-actions/photo/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../src/app/api/projects/[id]/field-actions/photo/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/field-actions/photo`, {
        method: 'POST',
        headers: { ...JSON_HEADERS, 'x-ezdraft-membership': env.member.membershipId },
        body: JSON.stringify({ id: randomUUID(), kind: 'photo_pin', photo: 'jpg' }),
      }),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-1402: signs a field photo upload; 200 { upload } (no money)',
  },
];
