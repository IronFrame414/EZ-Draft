// EZD-3127: the money-scan case of api/projects/[id]/material-selections/[selectionId]/image/route.ts. It uses the
// product image the product-image POST case made (order 2532). Test-only.
import { API, get, made, type MoneyCaseEntry } from '../../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2533,
    file: `${API}projects/[id]/material-selections/[selectionId]/image/route.ts`,
    method: 'GET',
    load: () =>
      import('../../../../../../../../src/app/api/projects/[id]/material-selections/[selectionId]/image/route'),
    request: async (env) => {
      const selectionId = made(env, 'productImageSelectionId');
      return {
        ...(await get(`/api/projects/${env.projectId}/material-selections/${selectionId}/image`)()),
        params: { id: env.projectId, selectionId },
      };
    },
    expectStatus: 200,
    note: "EZD-3127: the selection image's short signed link; 200 { url, expiresIn } (no money)",
  },
];
