// EZD-1207 (AC-EZD-1207-1; S18 Option card "Selects one option"; S18 Validation "One option per option group"; S18
// Events "selection.option_chosen (new)"; vault/build/assumptions/EZD-1207.md Settled rows "Where the choice is
// stored", "Events", "The EZD-1207 and EZD-1208 rows differ on selection.option_chosen", "The rows differ on whether a
// new send keeps the client's earlier choices", AC added -2 and -5; CLAUDE.md rule 4). Against the local database,
// with a real option send (EZD-1206) through the member's session and the signed-out client's routes:
//   - choosing B through POST /api/c/[token]/selections comes back with the page as the group's choice;
//   - AC-EZD-1207-2: choosing C after B leaves one selection row, C;
//   - an option id not of the group, or an offer not on the send, is refused (400);
//   - one selection.option_chosen event_log row per choice with the group, option and label; no notification;
//   - AC-EZD-1207-5: after approval a choice change is refused (409);
//   - a new send of the same options keeps the choice; a send whose options differ starts empty;
//   - two companies: one company's link cannot choose on another company's offer, and no member reads or writes the
//     selection rows (deny-all).
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { randomInt, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { GET } from '../../app/api/c/[token]/route';
import { POST } from '../../app/api/c/[token]/selections/route';
import type { ClientPageView } from '../../components/client/client-page-model';
import type { Database } from '../db/database.types';
import { createEmitter } from '../events/emit';
import { createEventLogSink } from '../events/event-log';
import { sendToClient } from './sends';

const ENV = { EMAIL_TRANSPORT: 'stub', EMAIL_FROM: 'EZ Draft Test <test@example.test>' };
const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const address = () => `198.18.${randomInt(0, 256)}.${randomInt(1, 255)}`;
const tokenOf = (link: string) => link.slice(link.lastIndexOf('/') + 1);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
const LABELS = ['A', 'B', 'C'] as const;

async function choose(token: string, body: unknown): Promise<Response> {
  return POST(
    new Request(`http://localhost:3000/api/c/${token}/selections`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': address() },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ token }) },
  );
}

async function page(token: string): Promise<ClientPageView> {
  const res = await GET(
    new Request(`http://localhost:3000/api/c/${token}`, { headers: { 'x-forwarded-for': address() } }),
    { params: Promise.resolve({ token }) },
  );
  expect(res.status).toBe(200);
  return ((await res.json()) as { page: ClientPageView }).page;
}

type Company = { tenant: string; project: string; sender: Session; group: string; options: Record<string, string> };

async function company(): Promise<Company> {
  const tenant = await createTenant();
  const m = await createMember({ tenantId: tenant, scope: 'all' });
  await setPermissions(tenant, m.membershipId, ['view_projects', 'edit_model', 'create_projects', 'send_to_client']);
  const sender = await signIn(m.email);
  const sql = harnessSql();
  const [c] = await sql<{ id: string }[]>`
    insert into public.customer (tenant_id, name, email)
    values (${tenant}::uuid, 'Jo Client', 'jo.client@example.test') returning id`;
  const created = await sender.serverDb.rpc('create_project', {
    p_name: 'Hendricks kitchen',
    p_address: '1 Test St',
    p_type: 'kitchen',
    p_customer_id: c!.id,
    p_scope_of_work: null as never,
  });
  expect(created.error).toBeNull();
  const project = (created.data as { project_id: string }[])[0]!.project_id;
  const lock = await sender.serverDb.rpc('acquire_edit_lock', { p_project: project, p_device_id: 'dev-a' });
  expect(lock.error).toBeNull();
  const epoch = Number((lock.data as { lock_epoch: number }).lock_epoch);
  const group = randomUUID();
  const options: Record<string, string> = {};
  const names = { A: 'Ridge only', B: 'Three beams', C: 'Coffered' } as const;
  for (const l of LABELS) options[l] = randomUUID();
  const saved = await sender.serverDb.rpc('save_objects', {
    p_project: project,
    p_lock_epoch: epoch,
    p_changes: LABELS.map((l) => ({
      id: options[l]!,
      base_seq: 0,
      deleted: false,
      type: 'design_option',
      schema_version: CURRENT_SCHEMA_VERSION,
      data: { groupId: group, groupName: 'Ceiling beams', label: l, name: names[l], status: 'draft', modelDelta: [] },
    })),
  });
  expect(saved.error).toBeNull();
  return { tenant, project, sender, group, options };
}

async function send(c: Company): Promise<{ id: string; token: string; offerId: string }> {
  const uploadId = randomUUID();
  for (const l of LABELS) {
    for (const size of [1600, 400]) {
      const { error } = await c.sender.serverDb.storage
        .from('media')
        .upload(`${c.tenant}/${c.project}/option-snapshots/${uploadId}/${l}-${size}.jpg`, JPEG, {
          contentType: 'image/jpeg',
        });
      expect(error).toBeNull();
    }
  }
  const r = await sendToClient(
    db(c.sender),
    {
      projectId: c.project,
      note: null,
      ticks: { renders: [], sheets: [], offers: [], optionGroups: [{ groupId: c.group, uploadId, specs: {} }] },
    },
    {
      env: ENV,
      requestIp: async () => null,
      kick: () => {},
      emit: createEmitter({ sinks: [createEventLogSink({ client: () => db(c.sender), requestIp: async () => null })] })
        .emit,
    },
  );
  if (!r.ok) throw new Error('send refused: ' + r.code);
  const token = tokenOf(r.send.link);
  const [row] = await harnessSql()<{ id: string; offer: string }[]>`
    select id, shared -> 'optionGroups' -> 0 ->> 'offerId' as offer from public.sent_package
    where project_id = ${c.project}::uuid order by created_at desc limit 1`;
  return { id: row!.id, token, offerId: row!.offer };
}

const rowsOf = (sendId: string) =>
  harnessSql()<{ offer_id: string; choice: string }[]>`
    select offer_id, choice from public.selection where sent_package_id = ${sendId}::uuid`;

describe('EZD-1207 Option choice (database)', () => {
  let one: Company;
  let two: Company;
  const extra: Company[] = [];
  let release: (() => Promise<void>) | null = null;

  beforeAll(async () => {
    release = await holdJobQueueShared();
    one = await company();
    two = await company();
  }, 240000);

  afterAll(async () => {
    try {
      for (const c of [one, two, ...extra]) {
        if (c?.tenant) await harnessSql()`delete from public.job where tenant_id = ${c.tenant}::uuid`;
      }
      await cleanup();
      await closeHarness();
    } finally {
      await release?.();
    }
  });

  it('AC-EZD-1207-1, -2: B comes back with the page; C after B leaves one row, C; one event per choice, no notice', async () => {
    const s = await send(one);
    const before = await page(s.token);
    const g = before.optionGroups?.[0];
    expect(g?.offerId).toBe(s.offerId);
    expect(g?.chosen).toBeNull();

    const sql = harnessSql();
    const since = (await sql<{ now: Date }[]>`select clock_timestamp() as now`)[0]!.now;
    const b = await choose(s.token, { offerId: s.offerId, choice: one.options.B });
    expect(b.status).toBe(200);
    expect(((await b.json()) as { selection: { choice: string } }).selection.choice).toBe(one.options.B);
    expect((await page(s.token)).optionGroups?.[0]?.chosen).toBe(one.options.B);

    expect((await choose(s.token, { offerId: s.offerId, choice: one.options.C })).status).toBe(200);
    expect(await rowsOf(s.id)).toEqual([{ offer_id: s.offerId, choice: one.options.C }]);
    expect((await page(s.token)).optionGroups?.[0]?.chosen).toBe(one.options.C);

    const events = await sql<{ details: Record<string, unknown> }[]>`
      select details from public.event_log
      where tenant_id = ${one.tenant}::uuid and action = 'selection.option_chosen' and object_id = ${s.id}::uuid
      order by at`;
    const detail = (label: string) => ({
      projectId: one.project,
      sentPackageId: s.id,
      offerId: s.offerId,
      kind: 'option_group',
      choice: one.options[label],
      groupId: one.group,
      optionId: one.options[label],
      label,
    });
    expect(events.map((e) => e.details)).toEqual([detail('B'), detail('C')]);
    const notices = await sql<{ id: string }[]>`
      select id from public.notification where tenant_id = ${one.tenant}::uuid and created_at >= ${since}`;
    expect(notices).toEqual([]);
  });

  it('refuses an option not of the group and an offer not on the send (400)', async () => {
    const s = await send(one);
    // The earlier send's choice (C) was kept on this send; the refused posts leave it as it is.
    const kept = await rowsOf(s.id);
    expect((await choose(s.token, { offerId: s.offerId, choice: randomUUID() })).status).toBe(400);
    expect((await choose(s.token, { offerId: s.offerId, choice: two.options.A })).status).toBe(400);
    expect((await choose(s.token, { offerId: randomUUID(), choice: one.options.A })).status).toBe(400);
    expect(await rowsOf(s.id)).toEqual(kept);
  });

  it('AC-EZD-1207-5: after approval a choice change is refused (409)', async () => {
    const s = await send(one);
    expect((await choose(s.token, { offerId: s.offerId, choice: one.options.A })).status).toBe(200);
    const setId = randomUUID();
    await harnessSql()`
      insert into public.selection_set (id, tenant_id, project_id, sent_package_id, model_version_id, items,
        printed_name, verified_email, signature_path, approved_tz)
      select ${setId}::uuid, sp.tenant_id, sp.project_id, sp.id, sp.model_version_id, '[]'::jsonb, 'Jo Client',
        'jo.client@example.test', sp.tenant_id::text || '/' || sp.project_id::text || '/approvals/' || ${setId} || '.png',
        'America/New_York'
      from public.sent_package sp where sp.id = ${s.id}::uuid`;
    const res = await choose(s.token, { offerId: s.offerId, choice: one.options.B });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('selection_locked');
    expect(await rowsOf(s.id)).toEqual([{ offer_id: s.offerId, choice: one.options.A }]);
  });

  it('a new send of the same options keeps the choice; a send whose options differ starts empty', async () => {
    const first = await send(two);
    expect((await choose(first.token, { offerId: first.offerId, choice: two.options.B })).status).toBe(200);
    const second = await send(two);
    expect(second.offerId).toBe(first.offerId);
    expect((await page(second.token)).optionGroups?.[0]?.chosen).toBe(two.options.B);
    // The client may still change it on the new send.
    expect((await choose(second.token, { offerId: second.offerId, choice: two.options.A })).status).toBe(200);

    // The previous send's group froze other options (an option was replaced since): nothing is copied.
    const sql = harnessSql();
    const [prev] = await sql<{ shared: { optionGroups: { options: { optionId: string }[] }[] } }[]>`
      select shared from public.sent_package where id = ${second.id}::uuid`;
    const shared = prev!.shared;
    shared.optionGroups[0]!.options[2]!.optionId = randomUUID();
    await sql`update public.sent_package set shared = ${sql.json(shared as never)} where id = ${second.id}::uuid`;
    const third = await send(two);
    expect(await rowsOf(third.id)).toEqual([]);
    expect((await page(third.token)).optionGroups?.[0]?.chosen).toBeNull();
  });

  it('two companies: a link cannot choose on another company’s offer; members read or write no selection row', async () => {
    // EZD-1214: company one's group was approved above and is not sent again, so a fresh company sends here.
    const three = await company();
    extra.push(three);
    const mine = await send(three);
    const theirs = await send(two);
    // Company one's link, company two's offer and option.
    expect((await choose(mine.token, { offerId: theirs.offerId, choice: two.options.A })).status).toBe(400);
    expect(await rowsOf(theirs.id)).toEqual([]);

    expect((await choose(theirs.token, { offerId: theirs.offerId, choice: two.options.C })).status).toBe(200);
    for (const s of [three.sender, two.sender]) {
      const read = await db(s).from('selection').select('id').eq('sent_package_id', theirs.id);
      expect(read.data ?? []).toEqual([]);
    }
    const write = await db(three.sender).from('selection').insert({
      tenant_id: two.tenant,
      project_id: two.project,
      sent_package_id: theirs.id,
      offer_id: theirs.offerId,
      choice: two.options.A,
    });
    expect(write.error).not.toBeNull();
    const change = await db(three.sender)
      .from('selection')
      .update({ choice: two.options.A })
      .eq('sent_package_id', theirs.id)
      .select('id');
    expect(change.data ?? []).toEqual([]);
    expect(await rowsOf(theirs.id)).toEqual([{ offer_id: theirs.offerId, choice: two.options.C }]);
  });
});
