// EZD-1014: the money-scan cases of api/projects/[id]/exports/model/route.ts. Each request makes a saved version of the
// case's project; the answer is that version's id and two signed uploads (no money). EZD-1019: GET answers View in
// AR's link. Test-only.
import { adminDb } from '../../../../../../rls/fixtures';
import { API, type CaseEnv, type MoneyCaseEntry, get, sendJson } from '../../../../../route-cases';

/** A saved version of the case's project (model_version), as a checkpoint makes one. */
export async function modelVersionFor(env: CaseEnv): Promise<string> {
  const r = await adminDb()
    .from('model_version')
    .insert({ tenant_id: env.tenantId, project_id: env.projectId, model_json: {}, schema_version: 1 })
    .select('id')
    .single();
  if (r.error) throw r.error;
  return (r.data as { id: string }).id;
}

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2240,
    file: `${API}projects/[id]/exports/model/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../src/app/api/projects/[id]/exports/model/route'),
    request: async (env) => ({
      ...(await sendJson('POST', `/api/projects/${env.projectId}/exports/model`, {
        versionId: await modelVersionFor(env),
      })()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    expectStatusWithout: { permission: 'export', status: 403 },
    note: 'EZD-1014: the version id and the signed uploads of model.glb and model.usdz (no money)',
  },
  // EZD-1019: View in AR's link, with View projects (runs after the POST above made a version).
  {
    order: 2245,
    file: `${API}projects/[id]/exports/model/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../../src/app/api/projects/[id]/exports/model/route'),
    request: async (env) => ({
      ...(await get(`/api/projects/${env.projectId}/exports/model`)()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-1019: the AR link of the model; 200 { url } (a signed link or null; no money)',
  },
];
