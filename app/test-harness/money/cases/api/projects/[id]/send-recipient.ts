// EZD-2074: the money-scan cases of api/projects/[id]/send-recipient/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-111: after the thumbnail cases, whose version must stay the newest.
  {
    order: 1610,
    file: `${API}projects/[id]/send-recipient/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/send-recipient/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/send-recipient`),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-111: the project client; 200 { recipient } (no money)',
  },
];
