// EZD-1203: the money-scan case of api/c/[token]/renders/route.ts. `order` is the run position across all case files
// (cases/index.ts sorts by it), so a case that reads an id from env.created runs after the case that sets it.
// Test-only.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { adminDb } from '../../../../../rls/fixtures';
import { API, BASE, latestSentPackage, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-1203 (AC-EZD-1203-1): the render gallery of a fresh send that ticked one client-ready render (which holds a
  // cost), with its preview and thumb files. No money field.
  {
    order: 1681,
    file: `${API}c/[token]/renders/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/c/[token]/renders/route'),
    request: async (env) => {
      const sent = await latestSentPackage(env);
      const renderId = randomUUID();
      const dir = `${env.tenantId}/${env.projectId}/${renderId}`;
      const render = await adminDb()
        .from('render')
        .insert({
          id: renderId,
          tenant_id: env.tenantId,
          project_id: env.projectId,
          model_version_id: sent.model_version_id,
          tier: 'standard',
          style: 'Daylight',
          render_no: 9000 + Math.floor(Math.random() * 900),
          status: 'client_ready',
          output_path: `${dir}/full.png`,
          preview_path: `${dir}/1600.jpg`,
          thumb_path: `${dir}/400.jpg`,
          cost_usd: 0.06,
          // Already compared with the model for good: the sweep's Model changed pass (sweep_render_checks) must not
          // queue a render_check job for this project, which sweep.db.test.ts would run (this file holds no queue lock).
          model_checked_at: '9999-12-31T00:00:00Z',
        });
      if (render.error) throw new Error(`render insert failed: ${render.error.code}`);
      for (const name of ['1600.jpg', '400.jpg']) {
        const up = await adminDb().storage.from('renders').upload(`${dir}/${name}`, Buffer.from('x'), { upsert: true });
        if (up.error) throw new Error('render file upload failed');
      }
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
          shared: { offers: [], renders: [{ renderId, thumbPath: `${dir}/400.jpg`, previewPath: `${dir}/1600.jpg` }] },
        });
      if (error) throw new Error(`sent_package insert failed: ${error.code}`);
      return { request: new Request(`${BASE}/api/c/${token}/renders`), params: { token } };
    },
    expectStatus: 200,
    note: 'EZD-1203: the client render gallery; 200 { renders } with codes, names and signed links (no money)',
  },
];
