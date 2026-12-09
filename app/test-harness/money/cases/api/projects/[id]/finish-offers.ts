// EZD-1215: the money-scan cases of api/projects/[id]/finish-offers/route.ts. The offer's item is a company catalog
// item holding every money column (catalogItemFor: cost 200, markup 35, sell 270); no answer carries any of them.
// POST keeps the offer id in env.created for PUT and DELETE. Test-only.
import { API, BASE, catalogItemFor, field, JSON_HEADERS, type MoneyCaseEntry } from '../../../../route-cases';

const load = () => import('../../../../../../src/app/api/projects/[id]/finish-offers/route');

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2310,
    file: `${API}projects/[id]/finish-offers/route.ts`,
    method: 'POST',
    load,
    request: async (env) => {
      const item = await catalogItemFor(env);
      env.created.set('finishItemId', item);
      return {
        request: new Request(`${BASE}/api/projects/${env.projectId}/finish-offers`, {
          method: 'POST',
          headers: JSON_HEADERS,
          body: JSON.stringify({ label: 'Faucet', items: [item] }),
        }),
        params: { id: env.projectId },
      };
    },
    expectStatus: 201,
    after: (body, env) => env.created.set('finishOfferId', field(body, 'offer', 'id')),
    note: 'EZD-1215: a finish offer; 201 { offer } (label and item ids, no money)',
  },
  {
    order: 2311,
    file: `${API}projects/[id]/finish-offers/route.ts`,
    method: 'PUT',
    load,
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/finish-offers`, {
        method: 'PUT',
        headers: JSON_HEADERS,
        body: JSON.stringify({
          offerId: env.created.get('finishOfferId'),
          label: 'Kitchen faucet',
          items: [env.created.get('finishItemId')],
        }),
      }),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-1215: a finish offer changed; 200 { offer } (no money)',
  },
  {
    order: 2330,
    file: `${API}projects/[id]/finish-offers/route.ts`,
    method: 'DELETE',
    load,
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/finish-offers`, {
        method: 'DELETE',
        headers: JSON_HEADERS,
        body: JSON.stringify({ offerId: env.created.get('finishOfferId') }),
      }),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-1215: a finish offer removed; 200 { ok } (no money)',
  },
];
