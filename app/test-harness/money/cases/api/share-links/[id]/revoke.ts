// EZD-2074: the money-scan cases of api/share-links/[id]/revoke/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, latestSentPackage, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1710,
    file: `${API}share-links/[id]/revoke/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/share-links/[id]/revoke/route'),
    request: async (env) => {
      const { id } = await latestSentPackage(env);
      return {
        request: new Request(`${BASE}/api/share-links/${id}/revoke`, { method: 'POST' }),
        params: { id },
      };
    },
    expectStatus: 200,
    note: 'EZD-1201: Turn off; 200 { link } (no money)',
  },
];
