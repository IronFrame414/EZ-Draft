// EZD-2117: the money-scan cases of api/catalog/[id]/texture/route.ts. `order` is the run position across all case
// files (cases/index.ts sorts by it). Test-only.
import { API, BASE, catalogItemFor, type MoneyCaseEntry } from '../../../../route-cases';

// A 1 × 1 PNG (a picture sharp can read).
const PNG_1X1 = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0),
);

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-2117: the item's own texture/photo; answers the item detail, its money per the member's switches.
  {
    order: 663,
    file: `${API}catalog/[id]/texture/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/catalog/[id]/texture/route'),
    request: async (env) => {
      const id = await catalogItemFor(env);
      const form = new FormData();
      form.set('file', new Blob([PNG_1X1]), 'photo.png');
      return {
        request: new Request(`${BASE}/api/catalog/${id}/texture`, { method: 'POST', body: form }),
        params: { id },
      };
    },
    expectStatus: 200,
    note: 'EZD-2117: 200 { item } (unitCost with See company costs; sellPrice, markupPct with See sell prices)',
  },
];
