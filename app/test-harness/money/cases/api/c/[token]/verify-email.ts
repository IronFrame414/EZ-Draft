// EZD-2074: the money-scan cases of api/c/[token]/verify-email/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { harnessSql } from '../../../../../rls/fixtures';
import { API, BASE, JSON_HEADERS, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-1210 (AC-EZD-1210-1): the client's email check on a fresh project with its own customer and client send. The
  // answer holds the masked email and the customer's name only. No money field.
  {
    order: 1660,
    file: `${API}c/[token]/verify-email/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/c/[token]/verify-email/route'),
    request: async (env) => {
      const sql = harnessSql();
      const email = `jo-${randomUUID().slice(0, 8)}@example.test`;
      const [c] = await sql<{ id: string }[]>`
        insert into public.customer (tenant_id, name, email)
        values (${env.tenantId}::uuid, 'Jo Client', ${email}) returning id`;
      const [p] = await sql<{ id: string }[]>`
        insert into public.project (tenant_id, name, address, type, customer_id)
        values (${env.tenantId}::uuid, ${`Verify ${email}`}, '1 Verify St', 'kitchen', ${c.id}::uuid) returning id`;
      const [v] = await sql<{ id: string }[]>`
        insert into public.model_version (project_id, tenant_id, model_json, schema_version)
        values (${p.id}::uuid, ${env.tenantId}::uuid, '{}'::jsonb, 1) returning id`;
      const token = randomBytes(32).toString('base64url');
      await sql`
        insert into public.sent_package (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at)
        values (${env.tenantId}::uuid, ${p.id}::uuid, ${v.id}::uuid, 'client', ${sql.json([email])},
          ${createHash('sha256').update(token).digest('hex')}, now() + interval '1 day')`;
      return {
        request: new Request(`${BASE}/api/c/${token}/verify-email`, {
          method: 'POST',
          headers: JSON_HEADERS,
          body: JSON.stringify({ email }),
        }),
        params: { token },
      };
    },
    expectStatus: 200,
    note: "EZD-1210: the client's email check; 200 { verified: { maskedEmail, name } } (no money)",
  },
];
