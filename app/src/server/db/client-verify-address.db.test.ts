// EZD-2101 (AC-EZD-2101-2, AC-EZD-2101-3; external audit X14 (a); S18 Signature card; 03b rule 11 "five attempts per
// hour"; vault/build/assumptions/EZD-2101.md), local database, through POST /api/c/[token]/verify-email and
// POST /api/c/[token]/approve. Wrong emails are counted per link and per address together:
//   - five wrong emails from one address refuse that address (429), but the correct email from another address still
//     verifies and Approve still works;
//   - the five stay per send: the refused address still checks on another send;
//   - the refused address is refused on Approve too, and wrong emails on Approve count for the address the same way;
//   - 20 wrong emails on one send from all addresses together refuse every address (the assumptions file's backstop);
//   - the attempt row holds the address key (a keyed hash), never the address;
//   - verify_client_email and approve_selection_set refuse a key that is not a hash; both stay anon only and gated;
//   - two companies: no member reads or changes an attempt row or its key.
import { randomInt } from 'node:crypto';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
// The approve route starts the job runner after a 200 (next/server after(), no request scope here).
vi.mock('../jobs/kick', () => ({ kickJobRunner: vi.fn() }));
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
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
import { POST as APPROVE } from '../../app/api/c/[token]/approve/route';
import { POST as VERIFY } from '../../app/api/c/[token]/verify-email/route';
import { clientLinkKey } from '../errors/client-link-throttle';
import { hashClientToken, newClientToken } from '../sends/token';

const address = () => `198.19.${randomInt(0, 256)}.${randomInt(1, 255)}`;
const keyOf = (x: string) => clientLinkKey(new Headers({ 'x-forwarded-for': x }), {}) as string;

function request(path: string, x: string, body: unknown): Request {
  return new Request(`http://localhost:3000${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': x },
    body: JSON.stringify(body),
  });
}

const verify = (token: string, x: string, email: string) =>
  VERIFY(request(`/api/c/${token}/verify-email`, x, { email }), { params: Promise.resolve({ token }) });

/** A clear signature pad with one dark stroke, as a PNG in base64. */
async function pad(): Promise<string> {
  const png = await sharp({
    create: { width: 68, height: 16, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([
      {
        input: { create: { width: 30, height: 2, channels: 4, background: { r: 20, g: 23, b: 28, alpha: 1 } } },
        left: 5,
        top: 7,
      },
    ])
    .png()
    .toBuffer();
  return png.toString('base64');
}

async function approve(token: string, x: string, email: string): Promise<Response> {
  const body = { email, printedName: 'Jo Hendricks', signature: await pad(), timeZone: 'America/Chicago' };
  return APPROVE(request(`/api/c/${token}/approve`, x, body), { params: Promise.resolve({ token }) });
}

const codeOf = async (res: Response) => ((await res.json()) as { error: { code: string } }).error.code;

describe('EZD-2101 wrong client emails are counted per link and per address', () => {
  let tenant = '';
  let other = '';
  let projects: string[] = [];
  let s: Session;
  let so: Session;
  let releaseQueue: (() => Promise<void>) | undefined;

  /** A client send of a new sent version of the project, with nothing to choose. */
  async function clientSend(projectId: string): Promise<{ id: string; token: string }> {
    const sql = harnessSql();
    const [{ n }] = await sql<{ n: number }[]>`
      select coalesce(max(version_no), 0)::int + 1 as n from public.model_version where project_id = ${projectId}::uuid`;
    const [v] = await sql<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
      values (${projectId}::uuid, ${tenant}::uuid, '{}'::jsonb, 1, true, ${n}, now()) returning id`;
    const { token, hash } = newClientToken();
    const [row] = await sql<{ id: string }[]>`
      insert into public.sent_package (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at)
      values (${tenant}::uuid, ${projectId}::uuid, ${v.id}::uuid, 'client', '["jo@example.com"]'::jsonb, ${hash},
        now() + interval '30 days')
      returning id`;
    return { id: row.id, token };
  }

  async function attempts(sendId: string, ipKey?: string): Promise<number> {
    const sql = harnessSql();
    const [{ n }] = ipKey
      ? await sql<{ n: number }[]>`select count(*)::int as n from public.client_link_attempt
          where sent_package_id = ${sendId}::uuid and ip_key = ${ipKey}`
      : await sql<{ n: number }[]>`select count(*)::int as n from public.client_link_attempt
          where sent_package_id = ${sendId}::uuid`;
    return n;
  }

  beforeAll(async () => {
    releaseQueue = await holdJobQueueShared();
    tenant = await createTenant();
    other = await createTenant();
    projects = await createProjects(tenant, 5);
    const sql = harnessSql();
    const [c] = await sql<{ id: string }[]>`
      insert into public.customer (tenant_id, name, email) values (${tenant}::uuid, 'Jo Hendricks', 'Jo@Example.com')
      returning id`;
    await sql`update public.project set customer_id = ${c.id}::uuid where id in ${sql(projects)}`;
    const mine = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, mine.membershipId, ['view_projects', 'send_to_client']);
    const theirs = await createMember({ tenantId: other, scope: 'all' });
    await setPermissions(other, theirs.membershipId, ['view_projects', 'send_to_client']);
    s = await signIn(mine.email);
    so = await signIn(theirs.email);
  }, 240000);

  afterAll(async () => {
    try {
      await cleanup();
      await closeHarness();
    } finally {
      await releaseQueue?.();
    }
  });

  it('AC-EZD-2101-2 @smoke five wrong emails from one address refuse that address; the correct email from another address still verifies and Approve still works', async () => {
    const { id, token } = await clientSend(projects[0]);
    const stranger = address();
    const client = address();
    for (let i = 0; i < 5; i++) {
      const res = await verify(token, stranger, `wrong${i}@example.com`);
      expect(res.status).toBe(403);
      expect(await codeOf(res)).toBe('client_email_mismatch');
    }
    expect(await attempts(id, keyOf(stranger))).toBe(5);

    // The address that used up its five is refused with no compare, even with the right email, on verify and Approve.
    const sixth = await verify(token, stranger, 'jo@example.com');
    expect(sixth.status).toBe(429);
    expect(await codeOf(sixth)).toBe('client_verify_throttled');
    const blocked = await approve(token, stranger, 'jo@example.com');
    expect(blocked.status).toBe(429);
    expect(await codeOf(blocked)).toBe('client_verify_throttled');
    expect(await attempts(id)).toBe(5);

    // The real client, at another address, is not locked out.
    const right = await verify(token, client, ' jo@example.COM ');
    expect(right.status).toBe(200);
    expect(await right.json()).toEqual({ verified: { maskedEmail: 'j••••@example.com', name: 'Jo Hendricks' } });
    const approved = await approve(token, client, 'jo@example.com');
    expect(approved.status).toBe(200);
    const [set] = await harnessSql()<{ verified_email: string }[]>`
      select verified_email from public.selection_set where sent_package_id = ${id}::uuid`;
    expect(set.verified_email).toBe('jo@example.com');
  });

  it('AC-EZD-2101-2 the five stay per send: the refused address still checks on another send', async () => {
    const first = await clientSend(projects[1]);
    const x = address();
    for (let i = 0; i < 5; i++) expect((await verify(first.token, x, 'nope@example.com')).status).toBe(403);
    expect((await verify(first.token, x, 'jo@example.com')).status).toBe(429);
    const second = await clientSend(projects[1]);
    expect((await verify(second.token, x, 'jo@example.com')).status).toBe(200);
    expect(await attempts(second.id)).toBe(0);
  });

  it('wrong emails on Approve count for the address too; the row holds the address key, never the address', async () => {
    const { id, token } = await clientSend(projects[2]);
    const x = address();
    for (let i = 0; i < 2; i++) expect((await verify(token, x, 'nope@example.com')).status).toBe(403);
    for (let i = 0; i < 3; i++) expect((await approve(token, x, 'nope@example.com')).status).toBe(403);
    expect((await approve(token, x, 'jo@example.com')).status).toBe(429);
    const rows = await harnessSql()<{ ip_key: string | null }[]>`
      select ip_key from public.client_link_attempt where sent_package_id = ${id}::uuid`;
    expect(rows).toHaveLength(5);
    for (const r of rows) {
      expect(r.ip_key).toBe(keyOf(x));
      expect(r.ip_key).toMatch(/^[0-9a-f]{64}$/);
    }
    // Tries older than an hour no longer count.
    await harnessSql()`update public.client_link_attempt set at = now() - interval '61 minutes'
      where sent_package_id = ${id}::uuid`;
    expect((await verify(token, x, 'jo@example.com')).status).toBe(200);
  });

  it('20 wrong emails on one send from all addresses together refuse every address', async () => {
    const { id, token } = await clientSend(projects[3]);
    // Four addresses, five wrong tries each: each is inside its own five.
    for (let a = 0; a < 4; a++) {
      const x = address();
      for (let i = 0; i < 5; i++) expect((await verify(token, x, `w${a}${i}@example.com`)).status).toBe(403);
    }
    expect(await attempts(id)).toBe(20);
    const fresh = await verify(token, address(), 'jo@example.com');
    expect(fresh.status).toBe(429);
    expect(await codeOf(fresh)).toBe('client_verify_throttled');
    expect((await approve(token, address(), 'jo@example.com')).status).toBe(429);
    expect(await attempts(id)).toBe(20);
    // 19 in the hour: a new address checks again.
    await harnessSql()`update public.client_link_attempt set at = now() - interval '61 minutes'
      where id = (select id from public.client_link_attempt where sent_package_id = ${id}::uuid limit 1)`;
    expect((await verify(token, address(), 'jo@example.com')).status).toBe(200);
  });

  it('AC-EZD-2101-3 both functions refuse a key that is not a hash, stay anon only and need the gate header', async () => {
    const { token } = await clientSend(projects[4]);
    const hash = hashClientToken(token);
    const key = keyOf(address());
    const verifyArgs = { p_token_hash: hash, p_email: 'jo@example.com', p_ip_key: key };
    const approveArgs = {
      p_token_hash: hash,
      p_email: 'jo@example.com',
      p_printed_name: 'Jo Hendricks',
      p_tz: 'America/Chicago',
      p_ip: null,
      p_set_id: null,
      p_ip_key: key,
    };
    for (const [fn, args] of [
      ['verify_client_email', verifyArgs],
      ['approve_selection_set', approveArgs],
    ] as const) {
      expect((await anonDb({ gate: false }).rpc(fn, args)).error, fn).not.toBeNull();
      expect((await s.serverDb.rpc(fn, args)).error, fn).not.toBeNull();
      const bad = await anonDb({ gate: true }).rpc(fn, { ...args, p_ip_key: '203.0.113.7' });
      expect(bad.error?.code, fn).toBe('22023');
      const ok = await anonDb({ gate: true }).rpc(fn, args);
      expect(ok.error, fn).toBeNull();
    }
  });

  it('AC-EZD-2101-3 two companies: no member reads or changes an attempt row or its address key', async () => {
    const { id, token } = await clientSend(projects[4]);
    const x = address();
    expect((await verify(token, x, 'wrong@example.com')).status).toBe(403);
    for (const db of [s.serverDb, so.serverDb, anonDb({ gate: true })]) {
      const read = await db.from('client_link_attempt').select('id, ip_key').eq('sent_package_id', id);
      expect(read.data ?? []).toEqual([]);
      const change = await db
        .from('client_link_attempt')
        .update({ ip_key: null })
        .eq('sent_package_id', id)
        .select('id');
      expect(change.data ?? []).toEqual([]);
      const gone = await db.from('client_link_attempt').delete().eq('sent_package_id', id).select('id');
      expect(gone.data ?? []).toEqual([]);
    }
    const write = await so.serverDb
      .from('client_link_attempt')
      .insert({ tenant_id: tenant, project_id: projects[4], sent_package_id: id, ip_key: keyOf(x) });
    expect(write.error).not.toBeNull();
    expect(await attempts(id, keyOf(x))).toBe(1);
  });
});
