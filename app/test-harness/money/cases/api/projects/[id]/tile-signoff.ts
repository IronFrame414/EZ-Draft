// EZD-734: the money-scan case of api/projects/[id]/tile-signoff/route.ts. `order` is the run position across all case
// files (cases/index.ts sorts by it). Test-only.
import { API, get, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-734: the tile layout's client sign-off for the room's floor tile fields.
  {
    order: 2000,
    file: `${API}projects/[id]/tile-signoff/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/tile-signoff/route'),
    request: async (env) => ({
      ...(await get(`/api/projects/${env.projectId}/tile-signoff`)()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-734: the tile layout sign-off; 200 { tileSignoff } (no money)',
  },
];
