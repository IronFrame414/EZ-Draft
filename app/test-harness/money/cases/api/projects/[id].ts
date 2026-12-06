// EZD-2074: the money-scan cases of api/projects/[id]/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, JSON_HEADERS, type MoneyCaseEntry } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1910,
    file: `${API}projects/[id]/route.ts`,
    method: 'PATCH',
    load: () => import('../../../../../src/app/api/projects/[id]/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}`, {
        method: 'PATCH',
        headers: JSON_HEADERS,
        body: JSON.stringify({ status: 'draft' }),
      }),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-124: the card menu Rename, Set status, Archive, Restore; 200 { changed } (no money)',
  },
];
