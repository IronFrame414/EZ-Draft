// EZD-2074: the money-scan cases of api/projects/[id]/versions/[versionId]/thumbnail/complete/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { uploadFile, type SignedUpload } from '../../../../../../../../../src/lib/storage/upload';
import { THUMB_WEBP } from '../../../../../../../../thumbnail/fixture';
import { API, BASE, made, type MoneyCaseEntry } from '../../../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1590,
    file: `${API}projects/[id]/versions/[versionId]/thumbnail/complete/route.ts`,
    method: 'POST',
    load: () =>
      import('../../../../../../../../../src/app/api/projects/[id]/versions/[versionId]/thumbnail/complete/route'),
    request: async (env) => {
      const versionId = made(env, 'thumbVersionId');
      const upload = JSON.parse(made(env, 'thumbUpload')) as SignedUpload;
      await uploadFile(upload, new Blob([THUMB_WEBP]), { contentType: 'image/webp' });
      return {
        request: new Request(
          `${BASE}/api/projects/${env.projectId}/versions/${versionId}/thumbnail/complete`,
          { method: 'POST' },
        ),
        params: { id: env.projectId, versionId },
      };
    },
    expectStatus: 200,
    note: 'EZD-224: records the thumbnail; 200 { thumbnail: { versionId } } (no money)',
  },
];
