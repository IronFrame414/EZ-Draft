// EZD-1204: the money-scan cases of api/c/[token]/comments/route.ts (client comments through the link). `order` is the
// run position across all case files (cases/index.ts sorts by it). Comments hold no money. Test-only.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { adminDb } from '../../../../../rls/fixtures';
import { API, BASE, latestSentPackage, type MoneyCaseEntry } from '../../../../route-cases';

const FILE = `${API}c/[token]/comments/route.ts`;
const load = () => import('../../../../../../src/app/api/c/[token]/comments/route');

/** A fresh live client send of the project, with its raw token. */
async function freshSend(env: Parameters<typeof latestSentPackage>[0]): Promise<string> {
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
      shared: { offers: [], renders: [] },
    });
  if (error) throw new Error(`sent_package insert failed: ${error.code}`);
  return token;
}

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2414,
    file: FILE,
    method: 'GET',
    load,
    request: async (env) => {
      const token = await freshSend(env);
      return { request: new Request(`${BASE}/api/c/${token}/comments`), params: { token } };
    },
    expectStatus: 200,
    note: 'EZD-1204: the client pins and replies a live link shows; 200 { comments } (no money)',
  },
  {
    order: 2415,
    file: FILE,
    method: 'POST',
    load,
    request: async (env) => {
      const token = await freshSend(env);
      return {
        request: new Request(`${BASE}/api/c/${token}/comments`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ renderId: randomUUID(), x: 0.5, y: 0.5, text: 'Can the island be 6" longer?' }),
        }),
        params: { token },
      };
    },
    expectStatus: 400,
    note: 'EZD-1204: a pin on a render the link does not show; 400 invalid_input (no money)',
  },
];
