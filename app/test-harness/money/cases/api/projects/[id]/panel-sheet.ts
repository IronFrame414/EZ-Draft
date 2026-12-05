// EZD-2074: the money-scan cases of api/projects/[id]/panel-sheet/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { API, BASE, JSON_HEADERS, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1820,
    file: `${API}projects/[id]/panel-sheet/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/projects/[id]/panel-sheet/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/panel-sheet`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ sheet: 'E2.0', panelId: randomUUID() }),
      }),
      params: { id: env.projectId },
    }),
    expectStatus: 204,
    note: 'EZD-708c: Add to E2.0 logs sheet.updated; 204 with no body (no money)',
  },
];
