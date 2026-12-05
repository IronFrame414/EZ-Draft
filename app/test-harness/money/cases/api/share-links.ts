// EZD-2074: the money-scan cases of api/share-links/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, type MoneyCaseEntry } from '../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1690,
    file: `${API}share-links/route.ts`,
    method: 'GET',
    load: () => import('../../../../src/app/api/share-links/route'),
    request: async (env) => get(`/api/share-links?projectId=${env.projectId}`)(),
    expectStatus: 200,
    note: 'EZD-1201: the Share panel list; 200 { links } (no money)',
  },
];
