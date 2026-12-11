// EZD-1206 (S07 Controls "Send options to client | Emails the client a share link to options A/B/C (3D layout snapshot
// per option plus any client-ready renders). Cost data never included. Freezes the sent version as 'Version N'"; S07
// Permissions "Send to client. No edit lock needed. Renders not required."; vault/build/assumptions/EZD-1206.md Settled
// rows; CLAUDE.md rule 4). Against the local database, with a real send through the member's session:
//   AC-EZD-1206-1: the sent package lists the three options (A, B, C) with a layout snapshot each, and the client
//     payload (the page route's answer) has no cost fields: no MONEY_FIELDS key, no cost, price or delta key, and none
//     of the option cost lines' numbers;
//   AC-EZD-1206-2: a send of the group with no renders succeeds and its three options' snapshot files are in the sent
//     folder;
//   AC-EZD-1206-3: after the send each option reads Sent · Version 1 (the project's first send, 09p: 1 + highest sent)
//     and three design_option.updated rows (status sent) exist;
//   AC-EZD-1206-4: a member without Send to client is refused (and cannot upload snapshots);
//   plus: a missing snapshot refuses the send and writes nothing; one option_group offer per group with no price;
//   another company can neither upload into, copy into, nor read the status of this project's options.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { randomInt, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  anonDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { GET } from '../../app/api/c/[token]/route';
import { GET as COMMENTS } from '../../app/api/c/[token]/comments/route';
import { GET as RENDERS } from '../../app/api/c/[token]/renders/route';
import { GET as SELECTIONS_PDF } from '../../app/api/c/[token]/selections-pdf/route';
import { GET as SHEETS } from '../../app/api/c/[token]/sheets/route';
import type { ClientPageView } from '../../components/client/client-page-model';
import type { Database } from '../db/database.types';
import { MONEY_FIELDS } from '../db/money-fields';
import { createEmitter } from '../events/emit';
import { createEventLogSink } from '../events/event-log';
import { sendToClient } from './sends';

const ENV = { EMAIL_TRANSPORT: 'stub', EMAIL_FROM: 'EZ Draft Test <test@example.test>' };
const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const address = () => `198.19.${randomInt(0, 256)}.${randomInt(1, 255)}`;
const tokenOf = (link: string) => link.slice(link.lastIndexOf('/') + 1);
// A JPEG's start of image marker and a few bytes: storage checks the type, not the picture.
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
const LABELS = ['A', 'B', 'C'] as const;

// Every client route answer of the send (Settled "No cost data": the test walks each), as text.
async function clientAnswers(token: string): Promise<string[]> {
  const ask = (h: (r: Request, c: { params: Promise<{ token: string }> }) => Promise<Response>, sub: string) =>
    h(new Request(`http://localhost:3000/api/c/${token}${sub}`, { headers: { 'x-forwarded-for': address() } }), {
      params: Promise.resolve({ token }),
    }).then((r) => r.text());
  return Promise.all([
    ask(GET, ''),
    ask(RENDERS, '/renders'),
    ask(SHEETS, '/sheets'),
    ask(COMMENTS, '/comments'),
    ask(SELECTIONS_PDF, '/selections-pdf'),
  ]);
}

async function page(token: string): Promise<{ page: ClientPageView; raw: string }> {
  const res = await GET(
    new Request(`http://localhost:3000/api/c/${token}`, { headers: { 'x-forwarded-for': address() } }),
    { params: Promise.resolve({ token }) },
  );
  expect(res.status).toBe(200);
  const raw = await res.text();
  return { page: (JSON.parse(raw) as { page: ClientPageView }).page, raw };
}

// EZD-1202's no-cost check (client-page.db.test.ts), with no allowed key: an option send carries no price at all.
const norm = (k: string) => k.toLowerCase().replace(/[_-]/g, '');
const MONEY_KEYS = new Set(MONEY_FIELDS.flatMap((f) => [norm(f.column), ...f.responseKeys.map(norm)]));
function keysOf(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) for (const v of value) keysOf(v, out);
  else if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      out.push(k);
      keysOf(v, out);
    }
  }
  return out;
}
const moneyKeys = (value: unknown) =>
  keysOf(value).filter((k) => MONEY_KEYS.has(norm(k)) || /cost|sell|markup|price|delta/i.test(k));

// EZD-2086: the no-cost check. The client answers also hold random text (UUIDs, test names such as
// "EZD-006 test 5757fbb4 1", signed link tokens, sent times), so a bare `not.toContain('9871')` failed whenever one of
// them held those digits by chance. The check proves that no cost reaches the client, not that the digits appear
// nowhere: it looks for each cost only as money-shaped text, that is a number standing on its own (not inside a longer
// run of letters, digits, "_" or "-", which is what an id, a hex name or a token is), with or without a sign, a
// currency mark, thousands separators or cents, after clock times are taken out ("10:19:29.613+00" is not $29,613).
// Number-typed JSON values are caught the same way (`"x":9871.23` stands on its own in the text).
// AC-EZD-2086-4: this file, with the three tests below and the database test that uses costLeaks, runs in the gate's
// test step (scripts/check.mjs); with them passing the gate no longer fails on this check.
const UNIT_COSTS = { A: 9871.23, B: 8762.34, C: 7653.45 } as const;
const QTY = 3;
// Each unit cost and each line total (qty × unit cost: 29613.69 for A), as the app could write it: whole dollars
// (cut or rounded; cents follow as ".23" or ",23") and integer cents.
const COST_NUMBERS = [
  ...new Set(
    Object.values(UNIT_COSTS).flatMap((cost) => {
      const unit = Math.round(cost * 100);
      return [unit, unit * QTY].flatMap((cents) => [Math.floor(cents / 100), Math.round(cents / 100), cents]);
    }),
  ),
];
// 29613 -> 29[,. ]?613: the thousands separators of the en and es number formats, or none.
const grouped = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, '[,.\\u00a0\\u202f]?');
const COST_PATTERN = new RegExp(
  `(?<![0-9A-Za-z_-])[-\\u2212]?(?:${COST_NUMBERS.map(grouped).join('|')})(?![0-9A-Za-z_])`,
  'g',
);
const CLOCK_TIME = /\d{2}:\d{2}:\d{2}(?:\.\d+)?/g;
const costLeaks = (text: string): string[] => text.replace(CLOCK_TIME, ' ').match(COST_PATTERN) ?? [];

describe('EZD-2086 the no-cost check of the client answers', () => {
  it('AC-EZD-2086-2: finds every option cost and the 29613 total in any form the app writes money', () => {
    for (const leak of [
      '9871.23',
      '9871',
      '8762.34',
      '8762',
      '7653.45',
      '7653',
      '29613',
      '29613.69',
      '$9,871.23',
      '$9871',
      '-$8,762.34',
      '+$7,653.45',
      '$29,613.69',
      '$29,614',
      '9.871,23 US$',
      '29 613,69',
      '987123',
      '{"unitCost":9871.23}',
      '{"total":29613.69,"qty":3}',
      '{"lines":[{"unit_cost":"7653.45"}]}',
      '{"amountCents":2961369}',
      'Beam lumber 3 x 8762.34 = 26287.02',
      'sent 2026-12-11T10:19:29.613Z total 29613',
    ]) {
      expect(costLeaks(leak), leak).not.toEqual([]);
    }
  });

  it('AC-EZD-2086-1: is not tripped by the digits inside a random id, test name, token or time', () => {
    for (const harmless of [
      '5757fbb4-9871-4b1c-8762-7653aa29613b',
      '98710000-0000-4000-8000-000000009871',
      'a9871fbb-0000-4000-8000-00000029613f',
      'EZD-006 test 9871fbb4 1',
      'EZD-006 test 5759871b 1',
      'EZD-006 test 00009871 2',
      'EZD-006 test 29613000 3',
      'member-87629871@example.test',
      '2026-12-11T10:19:29.613Z',
      '2026-12-11T10:19:29.613+00:00',
      '2026-12-11 10:19:29.613+00',
      '2026-12-11T10:19:26.287+00:00',
      '2026-12-11T09:08:07.987123+00:00',
      '2026-12-11T09:08:09.871Z',
      '{"sentAt":"2026-12-11T10:19:29.613+00:00","versionNo":1}',
      '/object/sign/exports/t/p/sent/s/option-A-1600.jpg?token=eyJhbGciOiJIUzI1NiJ9.eyJ1cmwiOiJ4OTg3MSJ9.x9871_7653-8762y',
      '{"exp":1765439871,"iat":1765429613}',
    ]) {
      expect(costLeaks(harmless), harmless).toEqual([]);
    }
  });

  // AC-EZD-2086-3 (20 runs in a row): what differs from one run of the database test to the next is only its random
  // ids, test names and times, so 20 runs' worth of them, each with every cost number forced into every place of a
  // UUID, a hex test name and the fraction of a sent time, never trip the check. The 20 real runs against the local
  // database are run by the builder (20 of 20 on 2026-12-11) and cannot be a test of their own.
  it('AC-EZD-2086-3: 20 runs of random ids, test names and times, with the cost digits forced in, never trip it', () => {
    const put = (host: string, at: number, digits: string) => host.slice(0, at) + digits + host.slice(at + digits.length);
    const hex = (n: number) => randomUUID().replace(/-/g, '').slice(0, n);
    for (let run = 0; run < 20; run += 1) {
      const texts: string[] = [];
      const pad = String(randomInt(0, 60)).padStart(2, '0');
      for (const digits of COST_NUMBERS.map(String)) {
        for (let at = 0; at + digits.length <= 32; at += 1) {
          const h = put(hex(32), at, digits);
          texts.push(`${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`);
        }
        for (let at = 0; at + digits.length <= 8; at += 1) {
          texts.push(`EZD-006 test ${put(hex(8), at, digits)} ${randomInt(1, 9)}`);
          texts.push(`member-${put(hex(8), at, digits)}@example.test`);
        }
        // Whole seconds and the fraction, as JavaScript ("…29.613Z") and Postgres ("…29.613+00:00") write a time.
        const frac = digits.slice(2, 8);
        for (const zone of ['Z', '+00:00', '+00']) {
          texts.push(`2026-12-11T${pad}:${pad}:${digits.slice(0, 2)}.${frac}${zone}`);
          texts.push(`2026-12-11 ${pad}:${pad}:${pad}.${digits.slice(0, 6)}${zone}`);
        }
      }
      const snapshot = JSON.stringify({ ids: texts, sentAt: new Date().toISOString(), versionNo: 1 });
      expect(costLeaks(snapshot)).toEqual([]);
    }
  });
});

describe('EZD-1206 Send options to client (database)', () => {
  let tenant = '';
  let other = '';
  let project = '';
  let sender: Session;
  let noSend: Session;
  let outsider: Session;
  const group = randomUUID();
  const options: Record<string, string> = {};
  let release: (() => Promise<void>) | null = null;

  const upload = async (s: Session, t: string, p: string, uploadId: string, labels: readonly string[]) => {
    const errors: unknown[] = [];
    for (const l of labels) {
      for (const size of [1600, 400]) {
        const { error } = await s.serverDb.storage
          .from('media')
          .upload(`${t}/${p}/option-snapshots/${uploadId}/${l}-${size}.jpg`, JPEG, { contentType: 'image/jpeg' });
        if (error) errors.push(error);
      }
    }
    return errors;
  };

  const send = (s: Session, uploadId: string) =>
    sendToClient(
      db(s),
      {
        projectId: project,
        note: null,
        ticks: {
          renders: [],
          sheets: [],
          offers: [],
          optionGroups: [{ groupId: group, uploadId, specs: { A: '6 beams · 24" o.c.', B: '8 beams', C: '4 beams' } }],
        },
      },
      {
        env: ENV,
        requestIp: async () => null,
        kick: () => {},
        // The app's event log sink, writing through the sender's session as a route's request does.
        emit: createEmitter({ sinks: [createEventLogSink({ client: () => db(s), requestIp: async () => null })] }).emit,
      },
    );

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tenant = await createTenant();
    other = await createTenant();
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m.membershipId, ['view_projects', 'edit_model', 'create_projects', 'send_to_client']);
    const n = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, n.membershipId, ['view_projects', 'edit_model']);
    const o = await createMember({ tenantId: other, scope: 'all' });
    await setPermissions(other, o.membershipId, ['view_projects', 'send_to_client']);
    sender = await signIn(m.email);
    noSend = await signIn(n.email);
    outsider = await signIn(o.email);

    const sql = harnessSql();
    const [c] = await sql<{ id: string }[]>`
      insert into public.customer (tenant_id, name, email)
      values (${tenant}::uuid, 'Zed Co', 'zedco@example.test') returning id`;
    const created = await sender.serverDb.rpc('create_project', {
      p_name: 'Hendricks den',
      p_address: '1 Test St',
      p_type: 'kitchen',
      p_customer_id: c!.id,
      p_scope_of_work: null as never,
    });
    expect(created.error).toBeNull();
    project = (created.data as { project_id: string }[])[0]!.project_id;

    // The three options of one group, saved under the lock (EZD-1009's design_option objects, no patches).
    const lock = await sender.serverDb.rpc('acquire_edit_lock', { p_project: project, p_device_id: 'dev-a' });
    expect(lock.error).toBeNull();
    const epoch = Number((lock.data as { lock_epoch: number }).lock_epoch);
    const names = { A: 'Box beams', B: 'Solid beams', C: 'Faux beams' } as const;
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
    // Internal cost lines with numbers found nowhere else (S07 "Option cost detail"); they must never reach the client.
    for (const [l, cost] of Object.entries(UNIT_COSTS)) {
      await sql`
        insert into public.design_option_cost_line (tenant_id, project_id, option_id, item, qty, unit_cost)
        values (${tenant}::uuid, ${project}::uuid, ${options[l]!}::uuid, 'Beam lumber', ${QTY}, ${cost})`;
    }
  }, 240000);

  afterAll(async () => {
    try {
      if (tenant) await harnessSql()`delete from public.job where tenant_id = ${tenant}::uuid`;
      await cleanup();
      await closeHarness();
    } finally {
      await release?.();
    }
  });

  it('refuses a send whose snapshots were not uploaded, and writes nothing', async () => {
    const uploadId = randomUUID();
    expect(await upload(sender, tenant, project, uploadId, ['A', 'B'])).toEqual([]);
    const r = await send(sender, uploadId);
    expect(r).toEqual({ ok: false, code: 'invalid_input' });
    const sql = harnessSql();
    const [{ n }] = await sql<{ n: number }[]>`
      select count(*)::int as n from public.sent_package where project_id = ${project}::uuid`;
    expect(n).toBe(0);
    const [{ o }] = await sql<{ o: number }[]>`
      select count(*)::int as o from public.selection_offer where project_id = ${project}::uuid`;
    expect(o).toBe(0);
  });

  it('AC-EZD-1206-4: a member without Send to client can neither upload snapshots nor send', async () => {
    const uploadId = randomUUID();
    const errors = await upload(noSend, tenant, project, uploadId, ['A']);
    expect(errors.length).toBe(2);
    const r = await send(noSend, uploadId);
    expect(r).toEqual({ ok: false, code: 'permission_denied' });
  });

  it('another company cannot upload into, copy into, or read the status of the project', async () => {
    expect((await upload(outsider, tenant, project, randomUUID(), ['A'])).length).toBe(2);
    const fake = `${tenant}/${project}/sent/${randomUUID()}/option-A-400.jpg`;
    const copy = await outsider.serverDb.storage.from('exports').upload(fake, JPEG, { contentType: 'image/jpeg' });
    expect(copy.error).not.toBeNull();
    const status = await outsider.serverDb.rpc('design_option_send_status', { p_project: project });
    expect(status.error).toBeNull();
    expect(status.data).toBeNull();
    // Nor can the sender copy into a send folder that is not one of their sends.
    const mine = await sender.serverDb.storage.from('exports').upload(fake, JPEG, { contentType: 'image/jpeg' });
    expect(mine.error).not.toBeNull();
  });

  it('AC-EZD-1206-1, -2, -3: sends the three options with a snapshot each, Version 1, and no cost', async () => {
    const uploadId = randomUUID();
    expect(await upload(sender, tenant, project, uploadId, LABELS)).toEqual([]);
    const r = await send(sender, uploadId);
    if (!r.ok) throw new Error('send refused: ' + r.code);
    expect(r.send.versionNo).toBe(1);

    const sql = harnessSql();
    const [row] = await sql<{ id: string; shared: { optionGroups: unknown[] } }[]>`
      select id, shared from public.sent_package where project_id = ${project}::uuid`;
    const id = row!.id;
    const frozen = row!.shared.optionGroups as {
      groupId: string;
      groupName: string;
      offerId: string;
      options: { optionId: string; label: string; name: string; spec: string; snapshot: { full: string; thumb: string } }[];
    }[];
    expect(frozen).toHaveLength(1);
    expect(frozen[0]!.groupId).toBe(group);
    expect(frozen[0]!.groupName).toBe('Ceiling beams');
    expect(frozen[0]!.options.map((o) => [o.label, o.optionId, o.name])).toEqual([
      ['A', options.A, 'Box beams'],
      ['B', options.B, 'Solid beams'],
      ['C', options.C, 'Faux beams'],
    ]);
    expect(frozen[0]!.options[0]!.spec).toBe('6 beams · 24" o.c.');
    for (const o of frozen[0]!.options) {
      expect(o.snapshot).toEqual({
        full: `${tenant}/${project}/sent/${id}/option-${o.label}-1600.jpg`,
        thumb: `${tenant}/${project}/sent/${id}/option-${o.label}-400.jpg`,
      });
    }
    expect(moneyKeys(row!.shared)).toEqual([]);

    // AC-EZD-1206-2: the six snapshot files are in the send's folder (no renders were sent).
    const files = await sql<{ name: string }[]>`
      select name from storage.objects where bucket_id = 'exports' and name like ${`${tenant}/${project}/sent/${id}/%`}
      order by name`;
    expect(files.map((f) => f.name.slice(f.name.lastIndexOf('/') + 1))).toEqual([
      'option-A-1600.jpg',
      'option-A-400.jpg',
      'option-B-1600.jpg',
      'option-B-400.jpg',
      'option-C-1600.jpg',
      'option-C-400.jpg',
    ]);

    // One option_group offer, choices the option ids, no price (zeros).
    const offers = await sql<{ id: string; choices: string[]; price_deltas: string[] }[]>`
      select id, choices::text[] as choices, price_deltas::text[] as price_deltas from public.selection_offer
      where project_id = ${project}::uuid and kind = 'option_group' and subject_id = ${group}::uuid`;
    expect(offers).toHaveLength(1);
    expect(offers[0]!.id).toBe(frozen[0]!.offerId);
    expect(offers[0]!.choices).toEqual([options.A, options.B, options.C]);
    expect(offers[0]!.price_deltas.map(Number)).toEqual([0, 0, 0]);

    // AC-EZD-1206-3: Sent · Version 1 for the group, and design_option.updated (sent) for each option.
    const status = await sender.serverDb.rpc('design_option_send_status', { p_project: project });
    expect(status.error).toBeNull();
    expect(status.data).toEqual([{ groupId: group, versionNo: 1 }]);
    const events = await sql<{ details: { optionId: string; label: string; status: string; groupId: string } }[]>`
      select details from public.event_log
      where tenant_id = ${tenant}::uuid and action = 'design_option.updated' and object_id = ${project}::uuid
      order by details ->> 'label'`;
    expect(events.map((e) => [e.details.label, e.details.optionId, e.details.status, e.details.groupId])).toEqual([
      ['A', options.A, 'sent', group],
      ['B', options.B, 'sent', group],
      ['C', options.C, 'sent', group],
    ]);

    // AC-EZD-1206-1: the client payload lists the three options with a signed snapshot each, and no cost.
    const { page: view, raw } = await page(tokenOf(r.send.link));
    const groups = view.optionGroups ?? [];
    expect(groups).toHaveLength(1);
    expect(groups[0]!.name).toBe('Ceiling beams');
    expect(groups[0]!.options.map((o) => o.label)).toEqual(['A', 'B', 'C']);
    for (const o of groups[0]!.options) {
      expect(o.thumb).toMatch(/option-[ABC]-400\.jpg/);
      expect(o.src).toMatch(/option-[ABC]-1600\.jpg/);
    }
    expect(raw.length).toBeGreaterThan(0);
    const answers = await clientAnswers(tokenOf(r.send.link));
    expect(answers).toHaveLength(5);
    for (const text of answers) {
      let body: unknown = text;
      try {
        body = JSON.parse(text);
      } catch {
        /* not JSON: the text check below still applies */
      }
      expect(moneyKeys(body)).toEqual([]);
      // No cost as money-shaped text (EZD-2086: see costLeaks; random ids, names and times cannot trip it).
      expect(costLeaks(text)).toEqual([]);
    }

    // The anon storage policy (CLAUDE.md rule 4): the signed-out server signs a sent option snapshot behind the live
    // link; a request without the gate header cannot; once the link is turned off, nobody can.
    const thumb = frozen[0]!.options[0]!.snapshot.thumb;
    const gated = await anonDb({ gate: true }).storage.from('exports').createSignedUrl(thumb, 60);
    expect(gated.error).toBeNull();
    const ungated = await anonDb({ gate: false }).storage.from('exports').createSignedUrl(thumb, 60);
    expect(ungated.error).not.toBeNull();
    await sql`update public.sent_package set revoked_at = now() where id = ${id}::uuid`;
    const revoked = await anonDb({ gate: true }).storage.from('exports').createSignedUrl(thumb, 60);
    expect(revoked.error).not.toBeNull();
  }, 120000);
});
