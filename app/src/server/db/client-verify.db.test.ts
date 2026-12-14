// EZD-1210 (AC-EZD-1210-1 "A wrong email keeps the pad locked"; S18 Signature card, Validation "Email must match the
// customer profile (case-insensitive)", Events "client.verified (new)"; R24 #32; 03b rule 11 "five attempts per
// hour"; vault/build/assumptions/EZD-1210.md Settled "Email check", "Verified state"; CLAUDE.md rule 4). Against the
// local database, through POST /api/c/[token]/verify-email:
//   - with profile "Jo@Example.com", " jo@example.COM " verifies (masked "j••••@example.com", the customer's name);
//     "jo@exampel.com" answers the mismatch code and nothing of the stored email;
//   - five wrong tries in an hour each answer the mismatch; the 6th, even the right email, is refused (429) with no
//     compare and no sixth attempt row;
//   - client.verified is written once per send, however many times the client verifies;
//   - a project with no customer never verifies; a revoked, expired or unknown link is not found (404);
//   - verify_client_email is anon only and needs the gate header;
//   - two companies: client_link_attempt rows are unreadable and unwritable to members of either company.
import { randomInt } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  anonDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { describeTenantIsolation } from '../../../test-harness/rls/isolation';
import { POST } from '../../app/api/c/[token]/verify-email/route';
import { hashClientToken, newClientToken } from '../sends/token';
import type { Database } from './database.types';
import { holdJobQueueSharedForFile } from '../../../test-harness/jobs/queue-lock';

// EZD-2095: this file makes job rows, so it holds the shared job-queue lock from before its first row to
// after its last cleanup (job-queue-lock-coverage.test.ts).
holdJobQueueSharedForFile();

const address = () => `198.19.${randomInt(0, 256)}.${randomInt(1, 255)}`;

// EZD-2101: wrong emails are counted per link and per address, so a test of the five passes one address.
async function verify(token: string, body: unknown, ip = address()): Promise<Response> {
  return POST(
    new Request(`http://localhost:3000/api/c/${token}/verify-email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ token }) },
  );
}

async function errorCode(res: Response): Promise<string> {
  return ((await res.json()) as { error: { code: string } }).error.code;
}

describe('EZD-1210 verify the client email', () => {
  let tenant = '';
  let other = '';
  let customerProject = '';
  let bareProject = '';
  let s: Session;
  let so: Session;

  async function clientSend(projectId: string, t = tenant): Promise<{ id: string; token: string }> {
    const sql = harnessSql();
    const [v] = await sql<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${projectId}::uuid, ${t}::uuid, '{}'::jsonb, 1) returning id`;
    const { token, hash } = newClientToken();
    const [row] = await sql<{ id: string }[]>`
      insert into public.sent_package (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at)
      values (${t}::uuid, ${projectId}::uuid, ${v.id}::uuid, 'client', '["jo@example.com"]'::jsonb, ${hash},
        now() + interval '30 days')
      returning id`;
    return { id: row.id, token };
  }

  async function attempts(sendId: string): Promise<number> {
    const [{ n }] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.client_link_attempt where sent_package_id = ${sendId}::uuid`;
    return n;
  }

  beforeAll(async () => {
    tenant = await createTenant();
    other = await createTenant();
    [customerProject, bareProject] = await createProjects(tenant, 2);
    const sql = harnessSql();
    // The customer profile of the settled test: "Jo@Example.com".
    const [c] = await sql<{ id: string }[]>`
      insert into public.customer (tenant_id, name, email) values (${tenant}::uuid, 'Jo Hendricks', 'Jo@Example.com')
      returning id`;
    await sql`update public.project set customer_id = ${c.id}::uuid where id = ${customerProject}::uuid`;
    const mine = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, mine.membershipId, ['view_projects', 'send_to_client']);
    const theirs = await createMember({ tenantId: other, scope: 'all' });
    await setPermissions(other, theirs.membershipId, ['view_projects', 'send_to_client']);
    s = await signIn(mine.email);
    so = await signIn(theirs.email);
  }, 240000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('AC-EZD-1210-1 @smoke a wrong email keeps the pad locked; the profile email, any case and spacing, unlocks it', async () => {
    const { id, token } = await clientSend(customerProject);
    const wrong = await verify(token, { email: 'jo@exampel.com' });
    expect(wrong.status).toBe(403);
    const text = await wrong.text();
    expect(JSON.parse(text)).toEqual({
      error: { code: 'client_email_mismatch', message_key: 'error.client_email_mismatch' },
    });
    expect(text.toLowerCase()).not.toContain('jo@example.com');
    expect(text).not.toContain('Jo Hendricks');
    expect(await attempts(id)).toBe(1);

    const right = await verify(token, { email: ' jo@example.COM ' });
    expect(right.status).toBe(200);
    expect(await right.json()).toEqual({ verified: { maskedEmail: 'j••••@example.com', name: 'Jo Hendricks' } });
    expect(await attempts(id)).toBe(1);
  });

  it('five wrong tries in an hour; the 6th is refused with no compare, even with the right email', async () => {
    const { id, token } = await clientSend(customerProject);
    const ip = address();
    for (let i = 0; i < 5; i++) {
      const res = await verify(token, { email: `wrong${i}@example.com` }, ip);
      expect(res.status).toBe(403);
    }
    expect(await attempts(id)).toBe(5);
    const sixth = await verify(token, { email: 'jo@example.com' }, ip);
    expect(sixth.status).toBe(429);
    expect(await errorCode(sixth)).toBe('client_verify_throttled');
    expect(await attempts(id)).toBe(5);

    // Tries older than an hour no longer count.
    await harnessSql()`update public.client_link_attempt set at = now() - interval '61 minutes'
      where sent_package_id = ${id}::uuid`;
    expect((await verify(token, { email: 'jo@example.com' }, ip)).status).toBe(200);
  });

  it('parallel wrong tries still stop at five', async () => {
    const { id, token } = await clientSend(customerProject);
    const ip = address();
    const res = await Promise.all(
      Array.from({ length: 8 }, (_, i) => verify(token, { email: `p${i}@example.com` }, ip)),
    );
    const statuses = res.map((r) => r.status).sort();
    expect(statuses).toEqual([403, 403, 403, 403, 403, 429, 429, 429]);
    expect(await attempts(id)).toBe(5);
  });

  it('a pasted email with a newline, tab or no-break space still matches', async () => {
    const { token } = await clientSend(customerProject);
    expect((await verify(token, { email: 'jo@example.com\n' })).status).toBe(200);
    expect((await verify(token, { email: '\tJo@Example.com\u00a0' })).status).toBe(200);
  });

  it('the limit is per send: another send of the project still checks', async () => {
    const first = await clientSend(customerProject);
    for (let i = 0; i < 5; i++) await verify(first.token, { email: 'nope@example.com' });
    const second = await clientSend(customerProject);
    expect((await verify(second.token, { email: 'jo@example.com' })).status).toBe(200);
  });

  it('client.verified is written once per send', async () => {
    const { id, token } = await clientSend(customerProject);
    expect((await verify(token, { email: 'jo@example.com' })).status).toBe(200);
    expect((await verify(token, { email: 'JO@example.com' })).status).toBe(200);
    const rows = await harnessSql()<{ details: Record<string, unknown> }[]>`
      select details from public.event_log
      where tenant_id = ${tenant}::uuid and action = 'client.verified' and object_id = ${id}::uuid`;
    expect(rows.map((r) => r.details)).toEqual([{ projectId: customerProject, sentPackageId: id }]);
  });

  it('a project with no customer never verifies', async () => {
    const { token } = await clientSend(bareProject);
    const res = await verify(token, { email: 'jo@example.com' });
    expect(res.status).toBe(403);
    expect(await errorCode(res)).toBe('client_email_mismatch');
  });

  it('a revoked, expired or unknown link is not found; a bad body is 400', async () => {
    const revoked = await clientSend(customerProject);
    await harnessSql()`update public.sent_package set revoked_at = now() where id = ${revoked.id}::uuid`;
    expect((await verify(revoked.token, { email: 'jo@example.com' })).status).toBe(404);
    const expired = await clientSend(customerProject);
    await harnessSql()`update public.sent_package set expires_at = now() - interval '1 second',
      created_at = now() - interval '2 days' where id = ${expired.id}::uuid`;
    expect((await verify(expired.token, { email: 'jo@example.com' })).status).toBe(404);
    expect((await verify(newClientToken().token, { email: 'jo@example.com' })).status).toBe(404);
    expect((await verify('not-a-token', { email: 'jo@example.com' })).status).toBe(404);

    const { id, token } = await clientSend(customerProject);
    expect((await verify(token, {})).status).toBe(400);
    expect((await verify(token, { email: '   ' })).status).toBe(400);
    expect((await verify(token, { email: 'jo@example.com', extra: 1 })).status).toBe(400);
    expect((await verify(token, { email: `${'a'.repeat(320)}@example.com` })).status).toBe(400);
    expect(await attempts(id)).toBe(0);
  });

  it('verify_client_email is anon only and needs the gate header', async () => {
    const { token } = await clientSend(customerProject);
    const args = { p_token_hash: hashClientToken(token), p_email: 'jo@example.com' };
    expect((await anonDb({ gate: false }).rpc('verify_client_email', args)).error).not.toBeNull();
    expect((await s.serverDb.rpc('verify_client_email', args)).error).not.toBeNull();
    const ok = await anonDb({ gate: true }).rpc('verify_client_email', args);
    expect(ok.error).toBeNull();
    expect((ok.data as { status: string }).status).toBe('verified');
  });

  it('two companies: no member reads or writes a client_link_attempt row', async () => {
    const { id, token } = await clientSend(customerProject);
    expect((await verify(token, { email: 'wrong@example.com' })).status).toBe(403);
    const mine = s.serverDb as unknown as SupabaseClient<Database>;
    const theirs = so.serverDb as unknown as SupabaseClient<Database>;
    for (const db of [mine, theirs]) {
      const read = await db.from('client_link_attempt').select('id').eq('sent_package_id', id);
      expect(read.data ?? []).toEqual([]);
      const gone = await db.from('client_link_attempt').delete().eq('sent_package_id', id).select('id');
      expect(gone.data ?? []).toEqual([]);
    }
    const write = await theirs
      .from('client_link_attempt')
      .insert({ tenant_id: tenant, project_id: customerProject, sent_package_id: id });
    expect(write.error).not.toBeNull();
    const anon = await anonDb({ gate: true }).from('client_link_attempt').select('id').eq('sent_package_id', id);
    expect(anon.data ?? []).toEqual([]);
    expect(await attempts(id)).toBe(1);
  });
});

// CLAUDE.md rule 4: the shared two-company check of the client_link_attempt table.
describeTenantIsolation('client_link_attempt', {
  makeRow: async (tenantId, ctx) => {
    const sql = harnessSql();
    const [v] = await sql<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${ctx.projectIds[0]}::uuid, ${tenantId}::uuid, '{}'::jsonb, 1) returning id`;
    const [sp] = await sql<{ id: string }[]>`
      insert into public.sent_package (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at)
      values (${tenantId}::uuid, ${ctx.projectIds[0]}::uuid, ${v.id}::uuid, 'client', '["c@example.test"]'::jsonb,
        ${newClientToken().hash}, now() + interval '1 day') returning id`;
    return { tenant_id: tenantId, project_id: ctx.projectIds[0], sent_package_id: sp.id, action: 'verify' };
  },
});
