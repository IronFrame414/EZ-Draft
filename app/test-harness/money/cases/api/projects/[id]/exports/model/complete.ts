// EZD-1014: the money-scan cases of api/projects/[id]/exports/model/complete/route.ts. Each request makes a saved
// version of the case's project and stores its two (tiny) files; the answer is their names and signed links (no
// money). Test-only.
import { adminDb } from '../../../../../../../rls/fixtures';
import { API, type MoneyCaseEntry, sendJson } from '../../../../../../route-cases';
import { modelVersionFor } from '../model';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2250,
    file: `${API}projects/[id]/exports/model/complete/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../../src/app/api/projects/[id]/exports/model/complete/route'),
    request: async (env) => {
      const versionId = await modelVersionFor(env);
      const dir = `${env.tenantId}/${env.projectId}/model/${versionId}`;
      for (const [name, type] of [
        ['model.glb', 'model/gltf-binary'],
        ['model.usdz', 'model/vnd.usdz+zip'],
      ] as const) {
        const up = await adminDb()
          .storage.from('exports')
          .upload(`${dir}/${name}`, new Uint8Array([0x50, 0x4b]), { contentType: type });
        if (up.error) throw up.error;
      }
      return {
        ...(await sendJson('POST', `/api/projects/${env.projectId}/exports/model/complete`, { versionId })()),
        params: { id: env.projectId },
      };
    },
    expectStatus: 200,
    expectStatusWithout: { permission: 'export', status: 403 },
    note: 'EZD-1014: the two model files as signed downloads (no money)',
  },
];
