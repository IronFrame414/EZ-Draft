// EZD-2074: the money-scan cases of api/c/[token]/selections/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { adminDb } from '../../../../../rls/fixtures';
import { API, BASE, JSON_HEADERS, latestSentPackage, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-1208 (AC-EZD-1208-1): a client choice on a fresh row of the same send with a finish offer. No money field.
  {
    order: 1650,
    file: `${API}c/[token]/selections/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/c/[token]/selections/route'),
    request: async (env) => {
      const sent = await latestSentPackage(env);
      const token = randomBytes(32).toString('base64url');
      const offerId = randomUUID();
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
          shared: {
            offers: [
              { offerId, kind: 'finish', label: 'Cabinet', choices: [{ key: 'white', label: 'Shaker White' }] },
            ],
          },
        });
      if (error) throw new Error(`sent_package insert failed: ${error.code}`);
      return {
        request: new Request(`${BASE}/api/c/${token}/selections`, {
          method: 'POST',
          headers: JSON_HEADERS,
          body: JSON.stringify({ offerId, choice: 'white' }),
        }),
        params: { token },
      };
    },
    expectStatus: 200,
    note: 'EZD-1208: a client choice; 200 { selection: { offerId, choice, chosenAt } } (no money)',
  },
];
