// EZD-1212: the money-scan case of api/projects/[id]/selections-pdf/route.ts. `order` is the run position across all
// case files (cases/index.ts sorts by it). Test-only.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { adminDb, harnessSql } from '../../../../../rls/fixtures';
import { API, BASE, JSON_HEADERS, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-1212 (AC-EZD-1212-1): the contractor's Selections PDF from the Export menu, after the responsibility box, on a
  // fresh project of the company with an approved client send whose file exists. The answer is the status, a signed
  // link and the file name. No money field.
  {
    order: 1667,
    file: `${API}projects/[id]/selections-pdf/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/projects/[id]/selections-pdf/route'),
    request: async (env) => {
      const sql = harnessSql();
      const [p] = await sql<{ id: string }[]>`
        insert into public.project (tenant_id, name, address, type)
        values (${env.tenantId}::uuid, ${`Selections PDF member ${randomUUID().slice(0, 8)}`}, '2 Pdf St', 'kitchen')
        returning id`;
      const [v] = await sql<{ id: string }[]>`
        insert into public.model_version (project_id, tenant_id, model_json, schema_version)
        values (${p.id}::uuid, ${env.tenantId}::uuid, '{}'::jsonb, 1) returning id`;
      const [s] = await sql<{ id: string }[]>`
        insert into public.sent_package (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at)
        values (${env.tenantId}::uuid, ${p.id}::uuid, ${v.id}::uuid, 'client', ${sql.json(['jo@example.test'])},
          ${createHash('sha256').update(randomBytes(32).toString('base64url')).digest('hex')}, now() + interval '1 day')
        returning id`;
      await sql`
        insert into public.selection_set (tenant_id, project_id, sent_package_id, model_version_id, items,
          printed_name, verified_email, signature_path, approved_tz)
        values (${env.tenantId}::uuid, ${p.id}::uuid, ${s.id}::uuid, ${v.id}::uuid, '[]'::jsonb, 'Jo Client',
          'jo@example.test', ${`${env.tenantId}/${p.id}/approvals/${randomUUID()}.png`}, 'America/New_York')`;
      const up = await adminDb()
        .storage.from('exports')
        .upload(`${env.tenantId}/${p.id}/selections/${s.id}.pdf`, Buffer.from('%PDF-1.7\n'), { upsert: true });
      if (up.error) throw new Error('selections pdf upload failed');
      return {
        request: new Request(`${BASE}/api/projects/${p.id}/selections-pdf`, {
          method: 'POST',
          headers: JSON_HEADERS,
          body: JSON.stringify({ acknowledged: true }),
        }),
        params: { id: p.id },
      };
    },
    expectStatus: 200,
    note: "EZD-1212: the contractor's Selections PDF; 200 { status, url, name } (no money)",
  },
  // EZD-2147 (AC-EZD-2147-2): the Export menu's question before it lists the Selections PDF: one flag, whether the
  // member is refused for want of See sell prices. A fresh project with no approved send answers false. No money field.
  {
    order: 1668,
    file: `${API}projects/[id]/selections-pdf/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/selections-pdf/route'),
    request: async (env) => {
      const [p] = await harnessSql()<{ id: string }[]>`
        insert into public.project (tenant_id, name, address, type)
        values (${env.tenantId}::uuid, ${`Selections PDF ask ${randomUUID().slice(0, 8)}`}, '3 Pdf St', 'kitchen')
        returning id`;
      return { request: new Request(`${BASE}/api/projects/${p.id}/selections-pdf`), params: { id: p.id } };
    },
    expectStatus: 200,
    note: 'EZD-2147: whether the Selections PDF needs See sell prices; 200 { sellPricesRequired } (no money)',
  },
];
