// EZD-1212: the money-scan case of api/c/[token]/selections-pdf/route.ts. `order` is the run position across all case
// files (cases/index.ts sorts by it). Test-only.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { adminDb, harnessSql } from '../../../../../rls/fixtures';
import { API, BASE, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-1212 (AC-EZD-1212-1): the client's Download selections PDF on an approved client send whose file exists. The
  // answer is the status and a signed link only. No money field.
  {
    order: 1666,
    file: `${API}c/[token]/selections-pdf/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/c/[token]/selections-pdf/route'),
    request: async (env) => {
      const sql = harnessSql();
      const [p] = await sql<{ id: string }[]>`
        insert into public.project (tenant_id, name, address, type)
        values (${env.tenantId}::uuid, ${`Selections PDF ${randomUUID().slice(0, 8)}`}, '1 Pdf St', 'kitchen')
        returning id`;
      const [v] = await sql<{ id: string }[]>`
        insert into public.model_version (project_id, tenant_id, model_json, schema_version)
        values (${p.id}::uuid, ${env.tenantId}::uuid, '{}'::jsonb, 1) returning id`;
      const token = randomBytes(32).toString('base64url');
      const [s] = await sql<{ id: string }[]>`
        insert into public.sent_package (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at)
        values (${env.tenantId}::uuid, ${p.id}::uuid, ${v.id}::uuid, 'client', ${sql.json(['jo@example.test'])},
          ${createHash('sha256').update(token).digest('hex')}, now() + interval '1 day') returning id`;
      await sql`
        insert into public.selection_set (tenant_id, project_id, sent_package_id, model_version_id, items,
          printed_name, verified_email, signature_path, approved_tz)
        values (${env.tenantId}::uuid, ${p.id}::uuid, ${s.id}::uuid, ${v.id}::uuid, '[]'::jsonb, 'Jo Client',
          'jo@example.test', ${`${env.tenantId}/${p.id}/approvals/${randomUUID()}.png`}, 'America/New_York')`;
      const up = await adminDb()
        .storage.from('exports')
        .upload(`${env.tenantId}/${p.id}/selections/${s.id}.pdf`, Buffer.from('%PDF-1.7\n'), { upsert: true });
      if (up.error) throw new Error('selections pdf upload failed');
      return { request: new Request(`${BASE}/api/c/${token}/selections-pdf`), params: { token } };
    },
    expectStatus: 200,
    note: "EZD-1212: the client's Download selections PDF; 200 { status, url } (no money)",
  },
];
