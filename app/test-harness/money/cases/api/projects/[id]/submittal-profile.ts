// EZD-2074: the money-scan cases of api/projects/[id]/submittal-profile/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, made, type MoneyCaseEntry, sendJson } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-712: the project's submittal profile in Project settings. The case company has its first profile from the
  // sheet-presets POST above.
  {
    order: 900,
    file: `${API}projects/[id]/submittal-profile/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/submittal-profile/route'),
    request: async (env) => ({
      ...(await get(`/api/projects/${env.projectId}/submittal-profile`)()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-712: the project profile and the choices; 200 { profileId, profiles, canManage } (no money)',
  },
  {
    order: 910,
    file: `${API}projects/[id]/submittal-profile/route.ts`,
    method: 'PATCH',
    load: () => import('../../../../../../src/app/api/projects/[id]/submittal-profile/route'),
    request: async (env) => ({
      ...(await sendJson('PATCH', `/api/projects/${env.projectId}/submittal-profile`, {
        profileId: made(env, 'submittalProfileId'),
      })()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-712: Project settings picks the profile; 200 { profileId } (no money)',
  },
];
