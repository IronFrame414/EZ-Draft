// EZD-1211: the money-scan case of api/c/[token]/approve/route.ts. `order` is the run position across all case files
// (cases/index.ts sorts by it). Test-only.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { harnessSql } from '../../../../../rls/fixtures';
import { API, BASE, JSON_HEADERS, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-1211 (AC-EZD-1211-1): the client's Approve on a fresh project with its own customer and a client send with
  // no offers (verification, printed name and signature are enough). The answer holds the signer, the time, the time
  // zone and the items only. No money field.
  {
    order: 1665,
    file: `${API}c/[token]/approve/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/c/[token]/approve/route'),
    request: async (env) => {
      const sql = harnessSql();
      const email = `jo-${randomUUID().slice(0, 8)}@example.test`;
      const [c] = await sql<{ id: string }[]>`
        insert into public.customer (tenant_id, name, email)
        values (${env.tenantId}::uuid, 'Jo Client', ${email}) returning id`;
      const [p] = await sql<{ id: string }[]>`
        insert into public.project (tenant_id, name, address, type, customer_id)
        values (${env.tenantId}::uuid, ${`Approve ${email}`}, '1 Approve St', 'kitchen', ${c.id}::uuid) returning id`;
      const [v] = await sql<{ id: string }[]>`
        insert into public.model_version (project_id, tenant_id, model_json, schema_version)
        values (${p.id}::uuid, ${env.tenantId}::uuid, '{}'::jsonb, 1) returning id`;
      const token = randomBytes(32).toString('base64url');
      await sql`
        insert into public.sent_package (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at)
        values (${env.tenantId}::uuid, ${p.id}::uuid, ${v.id}::uuid, 'client', ${sql.json([email])},
          ${createHash('sha256').update(token).digest('hex')}, now() + interval '1 day')`;
      // A 40 x 20 clear pad with one dark stroke.
      const png = await sharp({
        create: { width: 40, height: 20, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
      })
        .composite([
          {
            input: { create: { width: 30, height: 2, channels: 4, background: { r: 20, g: 23, b: 28, alpha: 1 } } },
            left: 5,
            top: 9,
          },
        ])
        .png()
        .toBuffer();
      return {
        request: new Request(`${BASE}/api/c/${token}/approve`, {
          method: 'POST',
          headers: JSON_HEADERS,
          body: JSON.stringify({
            email,
            printedName: 'Jo Client',
            signature: png.toString('base64'),
            timeZone: 'America/New_York',
          }),
        }),
        params: { token },
      };
    },
    expectStatus: 200,
    note: "EZD-1211: the client's Approve; 200 { approval: { printedName, approvedAt, timeZone, items } } (no money)",
  },
];
