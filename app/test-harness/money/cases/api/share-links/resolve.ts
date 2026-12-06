// EZD-2074: the money-scan cases of api/share-links/resolve/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { createHash, randomBytes } from 'node:crypto';
import { adminDb } from '../../../../rls/fixtures';
import { API, latestSentPackage, type MoneyCaseEntry, sendJson } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-1201: the share link routes, on the link the send case made. resolve runs on a second row of the same
  // send with a fresh token this case knows (the send's token is only in its email). No money field in any answer.
  {
    order: 1630,
    file: `${API}share-links/resolve/route.ts`,
    method: 'POST',
    load: () => import('../../../../../src/app/api/share-links/resolve/route'),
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
      return sendJson('POST', '/api/share-links/resolve', { token })();
    },
    expectStatus: 200,
    note: 'EZD-1201: an active link; 200 { link: { status, expiresAt } } (no money)',
  },
];
