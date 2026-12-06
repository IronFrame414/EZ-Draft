// EZD-2074: the money-scan cases of api/settings/sheet-presets/[id]/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, BASE, made, type MoneyCaseEntry, sendJson } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 880,
    file: `${API}settings/sheet-presets/[id]/route.ts`,
    method: 'PATCH',
    load: () => import('../../../../../../src/app/api/settings/sheet-presets/[id]/route'),
    request: async (env) => {
      const id = made(env, 'submittalProfileId');
      return {
        ...(await sendJson('PATCH', `/api/settings/sheet-presets/${id}`, {
          fields: { department: 'Palm Beach County Building' },
        })()),
        params: { id },
      };
    },
    expectStatus: 200,
    note: 'EZD-712: the inspector Save; 200 { profile } (no money)',
  },
  {
    order: 890,
    file: `${API}settings/sheet-presets/[id]/route.ts`,
    method: 'DELETE',
    load: () => import('../../../../../../src/app/api/settings/sheet-presets/[id]/route'),
    request: async (env) => {
      const id = made(env, 'submittalProfileId');
      return {
        request: new Request(`${BASE}/api/settings/sheet-presets/${id}`, { method: 'DELETE' }),
        params: { id },
      };
    },
    expectStatus: 409,
    note: 'EZD-712: the default cannot be deleted; 409 profile_is_default (no money)',
  },
];
