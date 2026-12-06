// EZD-2074: the money-scan cases of api/settings/libraries/details/[id]/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { newDetailData } from '@ezdraft/geometry';
import { API, BASE, get, made, type MoneyCaseEntry, sendJson } from '../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 820,
    file: `${API}settings/libraries/details/[id]/route.ts`,
    method: 'PATCH',
    load: () => import('../../../../../../../src/app/api/settings/libraries/details/[id]/route'),
    request: async (env) => {
      const id = made(env, 'libraryDetailId');
      return {
        ...(await sendJson('PATCH', `/api/settings/libraries/details/${id}`, {
          title: 'Shower curb 2',
        })()),
        params: { id },
      };
    },
    expectStatus: 200,
  },
  // EZD-814: library mode reads the row with its content and saves it (an id with no row makes one: Add).
  {
    order: 830,
    file: `${API}settings/libraries/details/[id]/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../../src/app/api/settings/libraries/details/[id]/route'),
    request: async (env) => ({
      ...(await get('/api/settings/libraries/details/new')()),
      params: { id: 'new' },
    }),
    expectStatus: 200,
    note: 'EZD-814: library mode; 200 { detail, hatches, parts } (no money)',
  },
  {
    order: 840,
    file: `${API}settings/libraries/details/[id]/route.ts`,
    method: 'PUT',
    load: () => import('../../../../../../../src/app/api/settings/libraries/details/[id]/route'),
    request: async () => {
      const id = randomUUID();
      return {
        ...(await sendJson('PUT', `/api/settings/libraries/details/${id}`, {
          data: newDetailData({
            number: 1,
            title: 'Niche',
            scale: '3',
            start: 'blank',
            layerId: randomUUID(),
            layerName: 'Layer 1',
          }),
        })()),
        params: { id },
      };
    },
    expectStatus: 201,
    note: 'EZD-814: library mode Add; 201 { detail } (no money)',
  },
  {
    order: 850,
    file: `${API}settings/libraries/details/[id]/route.ts`,
    method: 'DELETE',
    load: () => import('../../../../../../../src/app/api/settings/libraries/details/[id]/route'),
    request: async (env) => {
      const id = made(env, 'libraryDetailId');
      return {
        request: new Request(`${BASE}/api/settings/libraries/details/${id}`, { method: 'DELETE' }),
        params: { id },
      };
    },
    expectStatus: 200,
  },
];
