// EZD-2074: the money-scan cases of api/property-records/read/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, JSON_HEADERS, type MoneyCaseEntry } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1870,
    file: `${API}property-records/read/route.ts`,
    method: 'POST',
    load: () => import('../../../../../src/app/api/property-records/read/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/property-records/read`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ projectId: env.projectId, url: 'https://example.com/parcel' }),
      }),
    }),
    expectStatus: 200,
    note: 'EZD-711: a link the server may not fetch answers unreadable with no job; 200 { output } (no money)',
  },
];
