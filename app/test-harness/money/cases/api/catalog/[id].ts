// EZD-2074: the money-scan cases of api/catalog/[id]/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, catalogItemFor, get, type MoneyCaseEntry, sendJson } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-1607: the item detail. GET answers the item; PATCH saves a star and a markup (money the member cannot see is
  // ignored); DELETE hides the item. Each request makes its own item (catalogItemFor).
  {
    order: 630,
    file: `${API}catalog/[id]/route.ts`,
    method: 'GET',
    load: () => import('../../../../../src/app/api/catalog/[id]/route'),
    request: async (env) => {
      const id = await catalogItemFor(env);
      return { ...(await get(`/api/catalog/${id}`)()), params: { id } };
    },
    expectStatus: 200,
    note: 'EZD-1607: 200 { item } (unitCost with See company costs; sellPrice, markupPct with See sell prices)',
  },
  {
    order: 640,
    file: `${API}catalog/[id]/route.ts`,
    method: 'PATCH',
    load: () => import('../../../../../src/app/api/catalog/[id]/route'),
    request: async (env) => {
      const id = await catalogItemFor(env);
      return {
        ...(await sendJson('PATCH', `/api/catalog/${id}`, { isStandardSpec: true, markupPct: 10, unitCost: 250 })()),
        params: { id },
      };
    },
    expectStatus: 200,
    note: 'EZD-1607: 200 { item } (money keys as GET)',
  },
  {
    order: 650,
    file: `${API}catalog/[id]/route.ts`,
    method: 'DELETE',
    load: () => import('../../../../../src/app/api/catalog/[id]/route'),
    request: async (env) => {
      const id = await catalogItemFor(env);
      return {
        request: new Request(`${BASE}/api/catalog/${id}`, { method: 'DELETE' }),
        params: { id },
      };
    },
    expectStatus: 204,
    note: 'EZD-1607: 204 (no body)',
  },
];
