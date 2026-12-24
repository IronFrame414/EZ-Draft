// EZD-3127: the money-scan cases of api/projects/[id]/material-selections/product-image/route.ts (a product image
// selection from an uploaded photo; the table has no cost or price). Sets env.created productImageSelectionId for the
// [selectionId]/image case after it. Test-only.
import { API, BASE, field, type MoneyCaseEntry } from '../../../../../route-cases';

// A 1 × 1 PNG (a picture sharp can read), as the catalog texture case.
const PNG_1X1 = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0),
);

export const PRODUCT_IMAGE = {
  kind: 'product_image',
  name: 'Money scan wallpaper',
  data: { imagePath: null, width: 24, height: 24, productName: 'Money scan wallpaper', link: null },
};

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2532,
    file: `${API}projects/[id]/material-selections/product-image/route.ts`,
    method: 'POST',
    load: () =>
      import('../../../../../../../src/app/api/projects/[id]/material-selections/product-image/route'),
    request: async (env) => {
      const form = new FormData();
      form.set('selection', JSON.stringify(PRODUCT_IMAGE));
      form.set('file', new Blob([PNG_1X1]), 'photo.png');
      return {
        request: new Request(`${BASE}/api/projects/${env.projectId}/material-selections/product-image`, {
          method: 'POST',
          body: form,
        }),
        params: { id: env.projectId },
      };
    },
    expectStatus: 201,
    after: (body, env) => env.created.set('productImageSelectionId', field(body, 'selection', 'id')),
    note: 'EZD-3127: new product image from a photo; 201 { selection } (no money)',
  },
];
