// EZD-2074: the money-scan cases of api/projects/[id]/property-record/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, JSON_HEADERS, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1840,
    file: `${API}projects/[id]/property-record/route.ts`,
    method: 'PUT',
    load: () => import('../../../../../../src/app/api/projects/[id]/property-record/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/property-record`, {
        method: 'PUT',
        headers: JSON_HEADERS,
        body: JSON.stringify({
          fields: { parcelNo: null, owner: 'Money case', legalDescription: null, yearBuilt: 1975, livingArea: null },
          sourceUrl: null,
        }),
      }),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-711: the property appraiser import save; 200 { record } (no money)',
  },
  {
    order: 1850,
    file: `${API}projects/[id]/property-record/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/property-record/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/property-record`),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-711: the project property record; 200 { record } (no money)',
  },
];
