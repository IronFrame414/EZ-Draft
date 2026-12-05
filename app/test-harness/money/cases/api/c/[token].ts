// EZD-2074: the money-scan cases of api/c/[token]/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { createHash, randomBytes } from 'node:crypto';
import { adminDb } from '../../../../rls/fixtures';
import { API, BASE, latestSentPackage, type MoneyCaseEntry } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-1202 (AC-EZD-1202-1): the client page's data on a fresh row of the same send, as above. No money field.
  {
    order: 1640,
    file: `${API}c/[token]/route.ts`,
    method: 'GET',
    load: () => import('../../../../../src/app/api/c/[token]/route'),
    request: async (env) => {
      const sent = await latestSentPackage(env);
      const token = randomBytes(32).toString('base64url');
      const { error } = await adminDb()
        .from('sent_package')
        .insert({
          tenant_id: env.tenantId,
          project_id: env.projectId,
          model_version_id: sent.model_version_id,
          kind: 'client',
          recipients: sent.recipients,
          token_hash: createHash('sha256').update(token).digest('hex'),
          expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        });
      if (error) throw new Error(`sent_package insert failed: ${error.code}`);
      return { request: new Request(`${BASE}/api/c/${token}`), params: { token } };
    },
    expectStatus: 200,
    note: 'EZD-1202: the client page; 200 { page } with the fixed field list (no money)',
  },
];
