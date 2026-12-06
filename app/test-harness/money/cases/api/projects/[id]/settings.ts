// EZD-2074: the money-scan cases of api/projects/[id]/settings/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, JSON_HEADERS, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1890,
    file: `${API}projects/[id]/settings/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/settings/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/settings`, { method: 'GET' }),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-130: Project settings; 200 ProjectSettings (no money)',
  },
  {
    order: 1900,
    file: `${API}projects/[id]/settings/route.ts`,
    method: 'PATCH',
    load: () => import('../../../../../../src/app/api/projects/[id]/settings/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/settings`, {
        method: 'PATCH',
        headers: JSON_HEADERS,
        body: JSON.stringify({ scopeOfWork: 'Money route case' }),
      }),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-130: Project settings save; 200 ProjectSettings (no money)',
  },
];
