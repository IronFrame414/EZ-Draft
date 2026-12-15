// EZD-2117: the money-scan cases of api/catalog/[id]/spec-sheet/route.ts. `order` is the run position across all case
// files (cases/index.ts sorts by it). Test-only.
import { API, catalogItemFor, type MoneyCaseEntry, sendJson } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-2117: a spec sheet upload starts (an upload URL for the item's folder), and a finish naming no upload of the
  // member's is refused. Neither answer carries money.
  {
    order: 661,
    file: `${API}catalog/[id]/spec-sheet/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/catalog/[id]/spec-sheet/route'),
    request: async (env) => {
      const id = await catalogItemFor(env);
      return { ...(await sendJson('POST', `/api/catalog/${id}/spec-sheet`, { size: 1000 })()), params: { id } };
    },
    expectStatus: 200,
    note: 'EZD-2117: 200 { upload } (bucket, path, token, url; no money)',
  },
  {
    order: 662,
    file: `${API}catalog/[id]/spec-sheet/route.ts`,
    method: 'PUT',
    load: () => import('../../../../../../src/app/api/catalog/[id]/spec-sheet/route'),
    request: async (env) => {
      const id = await catalogItemFor(env);
      const path = `${env.tenantId}/tenant/catalog/items/${id}/00000000-0000-4000-8000-000000000000.pdf`;
      return { ...(await sendJson('PUT', `/api/catalog/${id}/spec-sheet`, { path })()), params: { id } };
    },
    expectStatus: 400,
    note: 'EZD-2117: 400 spec_sheet_invalid (no upload; the 200 answer is the item as GET /api/catalog/[id])',
  },
];
