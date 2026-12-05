// EZD-2074: the money-scan cases of api/settings/company/logo/check/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { adminDb } from '../../../../../../rls/fixtures';
import { logoPathFor } from '../../../../../../../src/server/company/company';
import { API, type MoneyCaseEntry, PNG_100, sendJson } from '../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1420,
    file: `${API}settings/company/logo/check/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../src/app/api/settings/company/logo/check/route'),
    request: async (env) => {
      const path = logoPathFor(env.tenantId, 'png');
      const { error } = await adminDb()
        .storage.from('media')
        .upload(path, PNG_100, { contentType: 'image/png' });
      if (error) throw new Error(`upload failed: ${error.message}`);
      env.created.set('checkedLogoPath', path);
      return sendJson('POST', '/api/settings/company/logo/check', { path })();
    },
    expectStatus: 200,
  },
];
