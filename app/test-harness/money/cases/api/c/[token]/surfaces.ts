// EZD-3135b: the money-scan cases of api/c/[token]/surfaces/route.ts. `order` is the run position across all case
// files (cases/index.ts sorts by it), so a case that reads an id from env.created runs after the case that sets it.
// Test-only.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { adminDb } from '../../../../../rls/fixtures';
import { API, BASE, JSON_HEADERS, latestSentPackage, type CaseEnv, type MoneyCaseEntry } from '../../../../route-cases';

// A fresh client send of the project whose frozen list holds one color surface (as freeze_send_surfaces writes it).
async function surfaceSend(env: CaseEnv): Promise<{ token: string; objectId: string }> {
  const sent = await latestSentPackage(env);
  const token = randomBytes(32).toString('base64url');
  const objectId = randomUUID();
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
        surfaces: [
          { objectId, slotKey: 'floor', room: 'Kitchen', label: 'Floor', selectionId: randomUUID(),
            name: 'Alabaster', kind: 'color', swatch: '#EDEAE0', thumbPath: null },
        ],
      },
    });
  if (error) throw new Error(`sent_package insert failed: ${error.code}`);
  return { token, objectId };
}

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-3135b (AC-EZD-3135b-3): the client page's surfaces. No money field.
  {
    order: 1651,
    file: `${API}c/[token]/surfaces/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/c/[token]/surfaces/route'),
    request: async (env) => {
      const { token } = await surfaceSend(env);
      return { request: new Request(`${BASE}/api/c/${token}/surfaces`), params: { token } };
    },
    expectStatus: 200,
    note: 'EZD-3135b: the send\'s frozen surfaces; 200 { surfaces } (no money)',
  },
  // EZD-3135b (AC-EZD-3135b-1): the client's approval of one surface. No money field.
  {
    order: 1652,
    file: `${API}c/[token]/surfaces/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/c/[token]/surfaces/route'),
    request: async (env) => {
      const { token, objectId } = await surfaceSend(env);
      return {
        request: new Request(`${BASE}/api/c/${token}/surfaces`, {
          method: 'POST',
          headers: JSON_HEADERS,
          body: JSON.stringify({ objectId, slotKey: 'floor' }),
        }),
        params: { token },
      };
    },
    expectStatus: 200,
    note: 'EZD-3135b: a surface approval; 200 { approval: { objectId, slotKey, approvedAt } } (no money)',
  },
];
