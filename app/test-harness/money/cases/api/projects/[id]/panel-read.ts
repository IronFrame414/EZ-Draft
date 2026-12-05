// EZD-2074: the money-scan cases of api/projects/[id]/panel-read/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { API, BASE, JSON_HEADERS, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1860,
    file: `${API}projects/[id]/panel-read/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/projects/[id]/panel-read/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/panel-read`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ fileId: randomUUID(), read: 'label' }),
      }),
      params: { id: env.projectId },
    }),
    expectStatus: 404,
    note: 'EZD-606: a file id with no panel photo row starts no job; 404 file_not_found (no money)',
  },
];
