// EZD-1211 (AC-EZD-1211-1 "Client acceptance test passes"; 12 Acceptance "Client: Signature logs name, date, IP;
// approval locks the version; link expires at 30 days and renews"; S18 Approve, Decision 1, States "Approved", "New
// version sent"; vault/build/assumptions/EZD-1211.md Settled rows, among them "AC added" (a) to (d); CLAUDE.md rule
// 4). Against the local database, through POST /api/c/[token]/approve. Expected values:
//   (a) after Approve, selection_set holds the printed name, approved_at, the request IP and signature_path, and
//       model_version_id equals the send's version; the signature file is a PNG at
//       `<tenant>/<project>/approvals/<selection_set id>.png` in the exports bucket;
//   (b) a second Approve of the same send is refused, and so is a later Choose on it;
//   (c) the sent version row is unchanged;
//   (d) the link resolves at 30 days − 1 s after the send but not at 30 days, and after Renew it resolves for 30 more
//       days (the 12 Client row and the Defaults default of 30);
//   - Approve needs the profile email again, a printed name of 1 to 200 characters, a signature with a stroke, and
//     one chosen offer; a send with no offers needs only the first three; a one-item finish offer counts as chosen;
//   - selection.approved holds the chosen and the open items; the sender's company members with Send to client get
//     the client_response `approved` notification;
//   - a newer client send takes the next approval: the older link's Approve is refused and the newer page notes the
//     earlier approval;
//   - approve_selection_set is anon only and needs the gate header; two companies: no member reads or writes a
//     selection_set row.
import { randomInt, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
// EZD-1212: the approve route starts the job runner after a 200 (next/server after(), no request scope here).
vi.mock('../jobs/kick', () => ({ kickJobRunner: vi.fn() }));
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
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { POST } from '../../app/api/c/[token]/approve/route';
import { POST as CHOOSE } from '../../app/api/c/[token]/selections/route';
import type { Database } from '../db/database.types';
import { clearStubOutbox } from '../email/test-harness/stub-transport';
import { createJobsDbClient } from '../jobs/db';
import { renewShareLink } from '../share-links/share-links';
import { readObject } from '../storage/objects';
import { loadClientPage } from './client-page';
import { resolveClientLink } from './resolve';
import { listProjectSelectionOffers } from './selections';
import { sendToClient } from './sends';
import { hashClientToken, newClientToken } from './token';

const ENV = { EMAIL_TRANSPORT: 'stub', EMAIL_FROM: 'EZ Draft Test <test@example.test>' };
const CABINET = '22222222-2222-4222-8222-222222222222';
const HARDWARE = '33333333-3333-4333-8333-333333333333';
const SINK = '44444444-4444-4444-8444-444444444444';
const OFFERS = [
  {
    offerId: CABINET,
    kind: 'finish',
    label: 'Cabinet',
    choices: [
      { key: 'shaker_midnight', label: 'Shaker Midnight' },
      { key: 'shaker_white', label: 'Shaker White' },
    ],
  },
  {
    offerId: HARDWARE,
    kind: 'finish',
    label: 'Hardware',
    choices: [
      { key: 'pull', label: '5" pull' },
      { key: 'knob', label: 'Knob' },
    ],
  },
];
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const address = () => `198.19.${randomInt(0, 256)}.${randomInt(1, 255)}`;

/** A clear pad of the given size, with one dark stroke unless `blank`. */
async function pad(o: { width?: number; height?: number; blank?: boolean } = {}): Promise<string> {
  const base = sharp({
    create: { width: o.width ?? 68, height: o.height ?? 16, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  });
  const drawn = o.blank
    ? base
    : base.composite([
        {
          input: { create: { width: 30, height: 2, channels: 4, background: { r: 20, g: 23, b: 28, alpha: 1 } } },
          left: 5,
          top: 7,
        },
      ]);
  return (await drawn.png().toBuffer()).toString('base64');
}

async function approve(token: string, body: unknown, ip = address()): Promise<Response> {
  return POST(
    new Request(`http://localhost:3000/api/c/${token}/approve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ token }) },
  );
}

async function choose(token: string, offerId: string, choice: string): Promise<Response> {
  return CHOOSE(
    new Request(`http://localhost:3000/api/c/${token}/selections`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': address() },
      body: JSON.stringify({ offerId, choice }),
    }),
    { params: Promise.resolve({ token }) },
  );
}

async function errorCode(res: Response): Promise<string> {
  return ((await res.json()) as { error: { code: string } }).error.code;
}

type SetRow = {
  id: string;
  model_version_id: string;
  items: unknown;
  printed_name: string;
  verified_email: string;
  signature_path: string;
  ip: string | null;
  approved_tz: string;
  approved_at: Date;
};

async function setsOf(sendId: string): Promise<SetRow[]> {
  return harnessSql()<SetRow[]>`
    select id, model_version_id, items, printed_name, verified_email, signature_path, host(ip) as ip, approved_tz,
      approved_at
    from public.selection_set where sent_package_id = ${sendId}::uuid`;
}

describe('EZD-1211 approve a client send', () => {
  let tenant = '';
  let other = '';
  let projects: string[] = [];
  let s: Session;
  let so: Session;
  let releaseQueue: (() => Promise<void>) | undefined;

  /** A client send of a new sent version of the project, with the given frozen offers. */
  async function clientSend(
    projectId: string,
    offers: unknown[] | null = OFFERS,
  ): Promise<{ id: string; token: string; versionId: string }> {
    const sql = harnessSql();
    const [{ n }] = await sql<{ n: number }[]>`
      select coalesce(max(version_no), 0)::int + 1 as n from public.model_version where project_id = ${projectId}::uuid`;
    const [v] = await sql<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
      values (${projectId}::uuid, ${tenant}::uuid, '{}'::jsonb, 1, true, ${n}, now()) returning id`;
    const { token, hash } = newClientToken();
    const [row] = await sql<{ id: string }[]>`
      insert into public.sent_package
        (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at, shared)
      values (${tenant}::uuid, ${projectId}::uuid, ${v.id}::uuid, 'client', '["jo@example.com"]'::jsonb, ${hash},
        now() + interval '30 days', ${offers === null ? null : sql.json({ offers } as never)})
      returning id`;
    return { id: row.id, token, versionId: v.id };
  }

  const body = async (over: Record<string, unknown> = {}) => ({
    email: 'jo@example.com',
    printedName: 'Jo Hendricks',
    signature: await pad(),
    timeZone: 'America/Chicago',
    ...over,
  });

  beforeAll(async () => {
    releaseQueue = await holdJobQueueShared();
    tenant = await createTenant();
    other = await createTenant();
    projects = await createProjects(tenant, 8);
    const sql = harnessSql();
    const [c] = await sql<{ id: string }[]>`
      insert into public.customer (tenant_id, name, email) values (${tenant}::uuid, 'Jo Hendricks', 'Jo@Example.com')
      returning id`;
    await sql`update public.project set customer_id = ${c.id}::uuid where id in ${sql(projects)}`;
    const mine = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, mine.membershipId, ['view_projects', 'edit_model', 'send_to_client']);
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

  it('AC-EZD-1211-1 @smoke (a) (b) (c) Approve records name, date, IP and signature for the sent version; a second Approve and a later Choose are refused; the version row is unchanged', async () => {
    const project = projects[0];
    const { id, token, versionId } = await clientSend(project);
    expect((await choose(token, CABINET, 'shaker_white')).status).toBe(200);
    const sql = harnessSql();
    const [before] = await sql<{ row: unknown }[]>`
      select to_jsonb(m) as row from public.model_version m where m.id = ${versionId}::uuid`;

    const started = Date.now();
    const res = await approve(token, await body({ printedName: '  Jo Hendricks  ' }), '203.0.113.7');
    expect(res.status).toBe(200);
    const json = (await res.json()) as { approval: Record<string, unknown> };
    expect(json.approval.printedName).toBe('Jo Hendricks');
    expect(json.approval.timeZone).toBe('America/Chicago');
    expect(json.approval.items).toEqual([
      { label: 'Cabinet', choice: 'Shaker White' },
      { label: 'Hardware', choice: null },
    ]);
    // Nothing of the email, the IP or the file leaves in the answer.
    const text = JSON.stringify(json).toLowerCase();
    for (const secret of ['jo@example.com', '203.0.113.7', 'approvals/']) expect(text).not.toContain(secret);

    // (a)
    const sets = await setsOf(id);
    expect(sets).toHaveLength(1);
    const set = sets[0];
    expect(set.printed_name).toBe('Jo Hendricks');
    expect(set.ip).toBe('203.0.113.7');
    expect(set.verified_email).toBe('jo@example.com');
    expect(set.approved_tz).toBe('America/Chicago');
    expect(set.model_version_id).toBe(versionId);
    expect(set.signature_path).toBe(`${tenant}/${project}/approvals/${set.id}.png`);
    expect(set.approved_at.getTime()).toBeGreaterThanOrEqual(started - 1000);
    expect(set.approved_at.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
    expect(Date.parse(json.approval.approvedAt as string)).toBe(set.approved_at.getTime());
    expect(set.items).toEqual([
      { offerId: CABINET, kind: 'finish', label: 'Cabinet', choiceKey: 'shaker_white', choice: 'Shaker White' },
      { offerId: HARDWARE, kind: 'finish', label: 'Hardware', choiceKey: null, choice: null },
    ]);
    const file = await readObject(createJobsDbClient(), { bucket: 'exports', path: set.signature_path });
    expect(file).not.toBeNull();
    expect(Array.from(file!.slice(0, 8))).toEqual(PNG_SIGNATURE);
    const meta = await sharp(file!).metadata();
    expect([meta.width, meta.height]).toEqual([68, 16]);
    const rows = await sql<{ selection_set_id: string | null }[]>`
      select selection_set_id from public.selection where sent_package_id = ${id}::uuid`;
    expect(rows.map((r) => r.selection_set_id)).toEqual([set.id]);

    // (b)
    const again = await approve(token, await body());
    expect(again.status).toBe(409);
    expect(await errorCode(again)).toBe('selection_locked');
    expect(await setsOf(id)).toHaveLength(1);
    const later = await choose(token, HARDWARE, 'knob');
    expect(later.status).toBe(409);
    expect(await errorCode(later)).toBe('selection_locked');

    // (c)
    const [after] = await sql<{ row: unknown }[]>`
      select to_jsonb(m) as row from public.model_version m where m.id = ${versionId}::uuid`;
    expect(after.row).toEqual(before.row);

    // The page is read-only with the approval record.
    const page = await loadClientPage(token);
    if (page.status !== 'active') throw new Error('page not active');
    expect(page.page.selectionsLocked).toBe(true);
    expect(page.page.approval).toEqual({
      printedName: 'Jo Hendricks',
      approvedAt: json.approval.approvedAt,
      timeZone: 'America/Chicago',
      items: [
        { label: 'Cabinet', choice: 'Shaker White' },
        { label: 'Hardware', choice: null },
      ],
    });
  });

  it('selection.approved holds the chosen and open items; members with Send to client are notified', async () => {
    const project = projects[1];
    const { id, token, versionId } = await clientSend(project);
    expect((await choose(token, HARDWARE, 'pull')).status).toBe(200);
    expect((await approve(token, await body(), '203.0.113.9')).status).toBe(200);
    const [set] = await setsOf(id);
    const sql = harnessSql();
    const events = await sql<{ details: unknown; actor_app_user_id: string | null; object_type: string }[]>`
      select details, actor_app_user_id, object_type from public.event_log
      where tenant_id = ${tenant}::uuid and action = 'selection.approved' and object_id = ${id}::uuid`;
    expect(events).toEqual([
      {
        actor_app_user_id: null,
        object_type: 'sent_package',
        details: {
          projectId: project,
          sentPackageId: id,
          selectionSetId: set.id,
          modelVersionId: versionId,
          actor: 'client',
          ip: '203.0.113.9',
          chosen: [{ label: 'Hardware', choice: '5" pull' }],
          open: ['Cabinet'],
        },
      },
    ]);
    const notes = await sql<{ payload: unknown; link: string }[]>`
      select payload, link from public.notification
      where tenant_id = ${tenant}::uuid and project_id = ${project}::uuid and kind = 'client_response'
        and payload ->> 'action' = 'approved'`;
    expect(notes).toEqual([{ payload: { action: 'approved', version: 'Version 1' }, link: `/projects/${project}` }]);
  });

  it('Approve needs the profile email, a printed name, a signature with a stroke and one chosen offer', async () => {
    const project = projects[2];
    const { id, token } = await clientSend(project);
    const sql = harnessSql();
    const files = async () =>
      (
        await sql<{ name: string }[]>`
          select name from storage.objects
          where bucket_id = 'exports' and name like ${`${tenant}/${project}/approvals/%`}`
      ).length;

    // No offer chosen yet (Choose alone is never approval, and Approve needs one choice).
    const none = await approve(token, await body());
    expect(none.status).toBe(409);
    expect(await errorCode(none)).toBe('approval_needs_choice');
    expect((await choose(token, CABINET, 'shaker_midnight')).status).toBe(200);
    expect(await setsOf(id)).toHaveLength(0);

    // A wrong email: the spec's mismatch answer, counted with the verify tries. EZD-2101: the tries are counted per
    // link and per address, so the five below come from one address.
    const ip = address();
    const wrong = await approve(token, await body({ email: 'jo@exampel.com' }), ip);
    expect(wrong.status).toBe(403);
    expect(await errorCode(wrong)).toBe('client_email_mismatch');
    const [{ n }] = await sql<{ n: number }[]>`
      select count(*)::int as n from public.client_link_attempt where sent_package_id = ${id}::uuid`;
    expect(n).toBe(1);

    // Printed name: required, at most 200 characters after trimming.
    expect((await approve(token, await body({ printedName: '   ' }))).status).toBe(400);
    expect((await approve(token, await body({ printedName: 'a'.repeat(201) }))).status).toBe(400);
    // Signature: a PNG with a stroke, at most 2000 px a side.
    expect((await approve(token, await body({ signature: await pad({ blank: true }) }))).status).toBe(400);
    expect((await approve(token, await body({ signature: await pad({ width: 2001 }) }))).status).toBe(400);
    const jpeg = await sharp({ create: { width: 20, height: 10, channels: 3, background: '#888' } }).jpeg().toBuffer();
    expect((await approve(token, await body({ signature: jpeg.toString('base64') }))).status).toBe(400);
    expect((await approve(token, await body({ signature: 'not base64!' }))).status).toBe(400);
    expect((await approve(token, { email: 'jo@example.com', printedName: 'Jo' })).status).toBe(400);
    expect((await approve(token, await body({ extra: 1 }))).status).toBe(400);
    expect(await setsOf(id)).toHaveLength(0);
    expect(await files()).toBe(0);

    // Five wrong emails in the hour: the next Approve is refused with no compare, even with the right email.
    for (let i = 0; i < 4; i++) await approve(token, await body({ email: `w${i}@example.com` }), ip);
    const throttled = await approve(token, await body(), ip);
    expect(throttled.status).toBe(429);
    expect(await errorCode(throttled)).toBe('client_verify_throttled');
    await sql`update public.client_link_attempt set at = now() - interval '61 minutes'
      where sent_package_id = ${id}::uuid`;

    // The profile email in any case, a 200-character name and a data URL signature approve. A time zone Intl does
    // not accept is kept as America/New_York.
    const ok = await approve(
      token,
      await body({
        email: ' JO@example.COM ',
        printedName: 'n'.repeat(200),
        signature: `data:image/png;base64,${await pad()}`,
        timeZone: 'Mars/Olympus',
      }),
    );
    expect(ok.status).toBe(200);
    const [set] = await setsOf(id);
    expect(set.printed_name).toBe('n'.repeat(200));
    expect(set.approved_tz).toBe('America/New_York');
    expect(await files()).toBe(1);
  });

  it('a send with no offers needs only the email, the name and the signature; a one-item offer counts as chosen', async () => {
    const bare = await clientSend(projects[3], null);
    expect((await approve(bare.token, await body())).status).toBe(200);
    expect((await setsOf(bare.id))[0].items).toEqual([]);

    const fixed = await clientSend(projects[4], [
      { offerId: SINK, kind: 'finish', label: 'Sink', choices: [{ key: 'undermount', label: 'Undermount steel' }] },
      OFFERS[1],
    ]);
    expect((await approve(fixed.token, await body())).status).toBe(200);
    expect((await setsOf(fixed.id))[0].items).toEqual([
      { offerId: SINK, kind: 'finish', label: 'Sink', choiceKey: 'undermount', choice: 'Undermount steel' },
      { offerId: HARDWARE, kind: 'finish', label: 'Hardware', choiceKey: null, choice: null },
    ]);
    // Approved on the one-item offer alone (no selection row): the send still takes no later choice.
    const later = await choose(fixed.token, HARDWARE, 'knob');
    expect(later.status).toBe(409);
    expect(await errorCode(later)).toBe('selection_locked');
  });

  it('a new version sent: the newer link takes the new signature and the earlier approval stays on record', async () => {
    const project = projects[5];
    const first = await clientSend(project);
    expect((await choose(first.token, CABINET, 'shaker_white')).status).toBe(200);
    expect((await approve(first.token, await body())).status).toBe(200);
    const second = await clientSend(project);
    const third = await clientSend(project);

    // The middle link is no longer the newest client send.
    expect((await choose(second.token, CABINET, 'shaker_midnight')).status).toBe(200);
    const stale = await approve(second.token, await body());
    expect(stale.status).toBe(409);
    expect(await errorCode(stale)).toBe('approval_superseded');
    expect(await setsOf(second.id)).toHaveLength(0);

    // The newest link is open for a new signature and notes the earlier approval.
    const [firstSet] = await setsOf(first.id);
    const page = await loadClientPage(third.token);
    if (page.status !== 'active') throw new Error('page not active');
    expect(page.page.selectionsLocked).toBe(false);
    expect(page.page.approval).toBeUndefined();
    expect(new Date(page.page.earlierApprovedAt!).getTime()).toBe(firstSet.approved_at.getTime());
    expect((await choose(third.token, HARDWARE, 'knob')).status).toBe(200);
    expect((await approve(third.token, await body())).status).toBe(200);

    // Both approvals are on record, each for its own version.
    const [thirdSet] = await setsOf(third.id);
    expect(thirdSet.model_version_id).toBe(third.versionId);
    expect((await setsOf(first.id))[0].model_version_id).toBe(first.versionId);
    const old = await loadClientPage(first.token);
    if (old.status !== 'active') throw new Error('old page not active');
    expect(old.page.approval?.printedName).toBe('Jo Hendricks');
  });

  it('(d) the link resolves at 30 days − 1 s after the send but not at 30 days; after Renew it resolves for 30 more days', async () => {
    const project = projects[6];
    clearStubOutbox();
    const db = s.serverDb as unknown as SupabaseClient<Database>;
    const sent = await sendToClient(db, { projectId: project, note: null }, { env: ENV });
    if (!sent.ok) throw new Error(`send failed: ${sent.code}`);
    const token = sent.send.link.split('/').pop() as string;
    const hash = hashClientToken(token);
    expect((await resolveClientLink(token))?.sentPackageId).toBe(sent.send.id);
    const sql = harnessSql();

    // now() is fixed inside one transaction, so the send is moved to an exact age and read at that instant through
    // the link filter every client function uses.
    const liveAtAge = async (from: 'created_at' | 'renewed_at', age: string): Promise<boolean> => {
      let live = false;
      await sql
        .begin(async (tx) => {
          await tx`
            update public.sent_package p
            set created_at = p.created_at + d.shift, expires_at = p.expires_at + d.shift,
              renewed_at = p.renewed_at + d.shift
            from (select (now() - ${age}::interval) - ${tx(from)} as shift
              from public.sent_package where id = ${sent.send.id}::uuid) d
            where p.id = ${sent.send.id}::uuid`;
          const [r] = await tx<{ id: string | null }[]>`select (private.live_client_send(${hash})).id as id`;
          live = r.id !== null;
          throw new Error('rollback');
        })
        .catch((e: Error) => {
          if (e.message !== 'rollback') throw e;
        });
      return live;
    };
    expect(await liveAtAge('created_at', '30 days -1 second')).toBe(true);
    expect(await liveAtAge('created_at', '30 days')).toBe(false);

    // Expired for real: the link no longer resolves and Approve is not found.
    await sql`update public.sent_package set created_at = created_at - interval '31 days',
      expires_at = expires_at - interval '31 days' where id = ${sent.send.id}::uuid`;
    expect(await resolveClientLink(token)).toBeNull();
    expect((await approve(token, await body())).status).toBe(404);

    // Renew: the same link works again, for 30 more days from the renewal.
    const renewed = await renewShareLink(db, sent.send.id, { requestIp: async () => null });
    expect(renewed.ok).toBe(true);
    expect((await resolveClientLink(token))?.sentPackageId).toBe(sent.send.id);
    expect(await liveAtAge('renewed_at', '30 days -1 second')).toBe(true);
    expect(await liveAtAge('renewed_at', '30 days')).toBe(false);
    // The renewed link takes the approval (the send carries no offers here).
    const page = await loadClientPage(token);
    if (page.status !== 'active') throw new Error('page not active');
    if (page.page.offers.length === 0) expect((await approve(token, await body())).status).toBe(200);
  });

  it('a revoked or unknown link is not found', async () => {
    const revoked = await clientSend(projects[7]);
    await harnessSql()`update public.sent_package set revoked_at = now() where id = ${revoked.id}::uuid`;
    expect((await approve(revoked.token, await body())).status).toBe(404);
    expect((await approve(newClientToken().token, await body())).status).toBe(404);
    expect((await approve('not-a-token', await body())).status).toBe(404);
  });

  it('approve_selection_set is anon only and needs the gate header', async () => {
    const { token } = await clientSend(projects[7], null);
    const args = {
      p_token_hash: hashClientToken(token),
      p_email: 'jo@example.com',
      p_printed_name: 'Jo Hendricks',
      p_tz: 'America/New_York',
      p_ip: null as unknown as string,
      p_set_id: null as unknown as string,
    };
    expect((await anonDb({ gate: false }).rpc('approve_selection_set', args)).error).not.toBeNull();
    expect((await s.serverDb.rpc('approve_selection_set', args)).error).not.toBeNull();
    const ok = await anonDb({ gate: true }).rpc('approve_selection_set', args);
    expect(ok.error).toBeNull();
    // The check-only call writes nothing.
    expect(ok.data).toEqual({ status: 'ready', tenantId: tenant, projectId: projects[7] });
  });

  it('two companies: no member reads or writes a selection_set row; the offers read stays inside the company', async () => {
    const project = projects[0];
    const [{ id }] = await harnessSql()<{ id: string }[]>`
      select id from public.selection_set where project_id = ${project}::uuid limit 1`;
    const mine = s.serverDb as unknown as SupabaseClient<Database>;
    const theirs = so.serverDb as unknown as SupabaseClient<Database>;
    for (const db of [mine, theirs]) {
      const read = await db.from('selection_set').select('id').eq('id', id);
      expect(read.data ?? []).toEqual([]);
      const changed = await db.from('selection_set').update({ printed_name: 'Someone Else' }).eq('id', id).select('id');
      expect(changed.data ?? []).toEqual([]);
      const gone = await db.from('selection_set').delete().eq('id', id).select('id');
      expect(gone.data ?? []).toEqual([]);
    }
    const anon = await anonDb({ gate: true }).from('selection_set').select('id').eq('id', id);
    expect(anon.data ?? []).toEqual([]);
    const [still] = await harnessSql()<{ printed_name: string }[]>`
      select printed_name from public.selection_set where id = ${id}::uuid`;
    expect(still.printed_name).toBe('Jo Hendricks');

    // S08 Selections list: the client sends' offers, chosen or open; another company's member gets nothing.
    const offers = await listProjectSelectionOffers(mine, project);
    expect(offers?.sent).toBe(true);
    expect(offers?.offers.map((o) => ({ offerId: o.offerId, kind: o.kind, label: o.label, choice: o.choice }))).toEqual([
      { offerId: CABINET, kind: 'finish', label: 'Cabinet', choice: 'Shaker White' },
      { offerId: HARDWARE, kind: 'finish', label: 'Hardware', choice: null },
    ]);
    expect(typeof offers?.offers[0].chosenAt).toBe('string');
    expect(offers?.offers[1].chosenAt).toBeNull();
    expect(await listProjectSelectionOffers(theirs, project)).toBeNull();
  });
});

// CLAUDE.md rule 4: the shared two-company check of the selection_set table.
describeTenantIsolation('selection_set', {
  makeRow: async (tenantId, ctx) => {
    const sql = harnessSql();
    const [v] = await sql<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${ctx.projectIds[0]}::uuid, ${tenantId}::uuid, '{}'::jsonb, 1) returning id`;
    const [sp] = await sql<{ id: string }[]>`
      insert into public.sent_package (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at)
      values (${tenantId}::uuid, ${ctx.projectIds[0]}::uuid, ${v.id}::uuid, 'client', '["c@example.test"]'::jsonb,
        ${newClientToken().hash}, now() + interval '1 day') returning id`;
    const id = randomUUID();
    return {
      id,
      tenant_id: tenantId,
      project_id: ctx.projectIds[0],
      sent_package_id: sp.id,
      model_version_id: v.id,
      items: [],
      printed_name: 'Jo Hendricks',
      verified_email: 'jo@example.com',
      signature_path: `${tenantId}/${ctx.projectIds[0]}/approvals/${id}.png`,
      approved_tz: 'America/New_York',
    };
  },
});
