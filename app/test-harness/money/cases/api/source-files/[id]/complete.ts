// EZD-2074: the money-scan cases of api/source-files/[id]/complete/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { adminDb } from '../../../../../rls/fixtures';
import { API, BASE, made, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 210,
    file: `${API}source-files/[id]/complete/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/source-files/[id]/complete/route'),
    request: async (env) => {
      const id = made(env, 'uploadStepFileId');
      const { error } = await adminDb()
        .storage.from('sources')
        .upload(made(env, 'uploadStepPath'), new Uint8Array(100).fill(0x61), {
          contentType: 'application/pdf',
        });
      if (error) throw new Error(`upload failed: ${error.message}`);
      return {
        request: new Request(`${BASE}/api/source-files/${id}/complete`, { method: 'POST' }),
        params: { id },
      };
    },
    expectStatus: 200,
    note: 'EZD-301: source_file view (no money)',
  },
];
