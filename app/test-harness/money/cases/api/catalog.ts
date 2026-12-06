// EZD-2074: the money-scan cases of api/catalog/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, catalogReadFor, get, type MoneyCaseEntry, sendJson } from '../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-401: the read-only catalog picker list (no money fields).
  {
    order: 600,
    file: `${API}catalog/route.ts`,
    method: 'GET',
    load: () => import('../../../../src/app/api/catalog/route'),
    request: get('/api/catalog'),
    expectStatus: 200,
    note: 'EZD-401: the company catalog; 200 { items } (unitCost with See company costs, EZD-406)',
  },
  // EZD-1601: the catalog drawer's read; sellPrice only with See sell prices, unitCost only with See company costs.
  {
    order: 610,
    file: `${API}catalog/route.ts`,
    method: 'GET',
    load: () => import('../../../../src/app/api/catalog/route'),
    request: get('/api/catalog?view=drawer'),
    expectStatus: 200,
    note: 'EZD-1601: the catalog drawer; 200 { items, library, recentlyAddedWindow } (unitCost, sellPrice gated)',
  },
  // EZD-1606: the Add product save, from a read row the case writes for the member (page price 289). The typed cost
  // and markup are written, and the item answered with unitCost and sellPrice, only for the member's money switches.
  {
    order: 620,
    file: `${API}catalog/route.ts`,
    method: 'POST',
    load: () => import('../../../../src/app/api/catalog/route'),
    request: async (env) =>
      sendJson('POST', '/api/catalog', {
        projectId: env.projectId,
        library: true,
        item: {
          readId: await catalogReadFor(env),
          name: 'Faucet',
          category: 'plumbing_fixtures',
          subcategory: 'faucet',
          brand: null,
          model: null,
          sku: null,
          finish: null,
          width: null,
          depth: null,
          height: null,
          unitCost: 289,
          markupPct: 35,
          leadTimeText: null,
          leadTimeDays: null,
          supplier: null,
          allowanceCategory: null,
          sourceUrl: null,
          installSpecs: {},
          aiConfidence: {},
        },
      })(),
    expectStatus: 201,
    note: 'EZD-1606: 201 { item } (unitCost with See company costs, sellPrice with See sell prices)',
  },
];
