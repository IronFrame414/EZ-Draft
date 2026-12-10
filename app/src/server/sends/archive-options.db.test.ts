// EZD-1214 (S07 Decisions (9); S07 States "Option approved ... read only"; S07 Controls "Option status pill"; S18 Option
// card; AC-EZD-1214-1, -2; vault/build/assumptions/EZD-1214.md Settled rows "How signing archives", "After approval",
// "Tests"; CLAUDE.md rule 4). Against the local database, with a real send of two option groups (EZD-1206) through the
// member's session, the client's choice (EZD-1207) and the signed approval (EZD-1211) through the client routes:
//   AC-EZD-1214-1: choosing option B without signing leaves A, B and C Sent, and no design_option.updated row other
//     than the send's (status sent) is written;
//   AC-EZD-1214-2: signing archives A and C and approves B, with three design_option.updated rows (B approved, A and C
//     archived) on the project;
//   AC-EZD-1214-3 (Settled "Tests"): the second group, with no choice, keeps its options Sent after signing, with no row;
//   plus: the composer no longer offers the approved group, but still offers the open one; another company cannot read
//   the statuses.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { randomInt, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
// The approve route starts the job runner after a 200 (next/server after(), no request scope here).
vi.mock('../jobs/kick', () => ({ kickJobRunner: vi.fn() }));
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
import { POST as APPROVE } from '../../app/api/c/[token]/approve/route';
import { POST as CHOOSE } from '../../app/api/c/[token]/selections/route';
import type { Database } from '../db/database.types';
import { createEmitter } from '../events/emit';
import { createEventLogSink } from '../events/event-log';
import { readComposer } from './composer';
import { sendToClient } from './sends';

const ENV = { EMAIL_TRANSPORT: 'stub', EMAIL_FROM: 'EZ Draft Test <test@example.test>' };
const EMAIL = 'jo.client@example.test';
const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const address = () => `198.18.${randomInt(0, 256)}.${randomInt(1, 255)}`;
const tokenOf = (link: string) => link.slice(link.lastIndexOf('/') + 1);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);

type Group = { id: string; options: Record<string, string> };
type Status = { groupId: string; versionNo: number; options?: { optionId: string; label: string; status: string }[] };

async function signature(): Promise<string> {
  const png = await sharp({ create: { width: 68, height: 16, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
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

const post = (
  h: (r: Request, c: { params: Promise<{ token: string }> }) => Promise<Response>,
  token: string,
  sub: string,
  body: unknown,
) =>
  h(
    new Request(`http://localhost:3000/api/c/${token}/${sub}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': address() },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ token }) },
  );

describe('EZD-1214 Archive options on signing (database)', () => {
  let tenant: string;
  let project: string;
  let sender: Session;
  let outsider: Session;
  let beams: Group;
  let lights: Group;
  let release: (() => Promise<void>) | null = null;

  const statusOf = async (s: Session) => {
    const r = await s.serverDb.rpc('design_option_send_status', { p_project: project });
    expect(r.error).toBeNull();
    return r.data as Status[] | null;
  };
  const decidedEvents = () =>
    harnessSql()<{ object_type: string; object_id: string; details: Record<string, string> }[]>`
      select object_type, object_id, details from public.event_log
      where tenant_id = ${tenant}::uuid and action = 'design_option.updated' and details ->> 'status' <> 'sent'
      order by details ->> 'groupId', details ->> 'label'`;

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tenant = await createTenant();
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m.membershipId, ['view_projects', 'edit_model', 'create_projects', 'send_to_client']);
    sender = await signIn(m.email);
    const otherTenant = await createTenant();
    const o = await createMember({ tenantId: otherTenant, scope: 'all' });
    await setPermissions(otherTenant, o.membershipId, ['view_projects', 'send_to_client']);
    outsider = await signIn(o.email);

    const sql = harnessSql();
    const [c] = await sql<{ id: string }[]>`
      insert into public.customer (tenant_id, name, email)
      values (${tenant}::uuid, 'Jo Client', ${EMAIL}) returning id`;
    const created = await sender.serverDb.rpc('create_project', {
      p_name: 'Hendricks kitchen',
      p_address: '1 Test St',
      p_type: 'kitchen',
      p_customer_id: c!.id,
      p_scope_of_work: null as never,
    });
    expect(created.error).toBeNull();
    project = (created.data as { project_id: string }[])[0]!.project_id;
    const lock = await sender.serverDb.rpc('acquire_edit_lock', { p_project: project, p_device_id: 'dev-a' });
    expect(lock.error).toBeNull();
    const epoch = Number((lock.data as { lock_epoch: number }).lock_epoch);
    const make = (labels: readonly string[]): Group => ({
      id: randomUUID(),
      options: Object.fromEntries(labels.map((l) => [l, randomUUID()])),
    });
    beams = make(['A', 'B', 'C']);
    lights = make(['A', 'B']);
    const changes = [
      [beams, 'Ceiling beams'],
      [lights, 'Pendant lights'],
    ].flatMap(([g, name]) =>
      Object.entries((g as Group).options).map(([l, id]) => ({
        id,
        base_seq: 0,
        deleted: false,
        type: 'design_option',
        schema_version: CURRENT_SCHEMA_VERSION,
        data: { groupId: (g as Group).id, groupName: name, label: l, name: `${name} ${l}`, status: 'draft', modelDelta: [] },
      })),
    );
    const saved = await sender.serverDb.rpc('save_objects', { p_project: project, p_lock_epoch: epoch, p_changes: changes });
    expect(saved.error).toBeNull();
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

  it('AC-EZD-1214-1, -2, -3: B chosen leaves all Sent; signing approves B, archives A and C, leaves the open group Sent', async () => {
    const uploads: { groupId: string; uploadId: string; specs: Record<string, string> }[] = [];
    for (const g of [beams, lights]) {
      const uploadId = randomUUID();
      for (const l of Object.keys(g.options)) {
        for (const size of [1600, 400]) {
          const { error } = await sender.serverDb.storage
            .from('media')
            .upload(`${tenant}/${project}/option-snapshots/${uploadId}/${l}-${size}.jpg`, JPEG, {
              contentType: 'image/jpeg',
            });
          expect(error).toBeNull();
        }
      }
      uploads.push({ groupId: g.id, uploadId, specs: {} });
    }
    const sent = await sendToClient(
      db(sender),
      { projectId: project, note: null, ticks: { renders: [], sheets: [], offers: [], optionGroups: uploads } },
      {
        env: ENV,
        requestIp: async () => null,
        kick: () => {},
        emit: createEmitter({ sinks: [createEventLogSink({ client: () => db(sender), requestIp: async () => null })] })
          .emit,
      },
    );
    if (!sent.ok) throw new Error('send refused: ' + sent.code);
    const token = tokenOf(sent.send.link);
    const [row] = await harnessSql()<{ shared: { optionGroups: { groupId: string; offerId: string }[] } }[]>`
      select shared from public.sent_package where project_id = ${project}::uuid`;
    const beamsOffer = row!.shared.optionGroups.find((g) => g.groupId === beams.id)!.offerId;

    // AC-EZD-1214-1: B chosen, not signed: both groups read Sent · Version 1, nothing is decided and the choice writes
    // no design_option.updated row at all.
    const allEvents = async () =>
      (
        await harnessSql()<{ n: number }[]>`
          select count(*)::int as n from public.event_log
          where tenant_id = ${tenant}::uuid and action = 'design_option.updated'`
      )[0]!.n;
    const sentRows = await allEvents();
    expect(sentRows).toBe(5);
    expect((await post(CHOOSE, token, 'selections', { offerId: beamsOffer, choice: beams.options.B })).status).toBe(200);
    expect(await allEvents()).toBe(sentRows);
    const before = await statusOf(sender);
    expect(before).toEqual(
      [
        { groupId: beams.id, versionNo: 1 },
        { groupId: lights.id, versionNo: 1 },
      ].sort((a, b) => a.groupId.localeCompare(b.groupId)),
    );
    expect(await decidedEvents()).toEqual([]);
    // Both groups were offered before signing.
    const composerBefore = await readComposer(db(sender), project);
    expect(composerBefore?.optionGroups?.map((g) => g.id).sort()).toEqual([beams.id, lights.id].sort());

    // AC-EZD-1214-2: signing.
    const signed = await post(APPROVE, token, 'approve', {
      email: EMAIL,
      printedName: 'Jo Hendricks',
      signature: await signature(),
      timeZone: 'America/New_York',
    });
    expect(signed.status).toBe(200);

    const after = await statusOf(sender);
    const beamsStatus = after?.find((s) => s.groupId === beams.id);
    expect(beamsStatus).toEqual({
      groupId: beams.id,
      versionNo: 1,
      options: [
        { optionId: beams.options.A, label: 'A', status: 'archived' },
        { optionId: beams.options.B, label: 'B', status: 'approved' },
        { optionId: beams.options.C, label: 'C', status: 'archived' },
      ],
    });
    // AC-EZD-1214-3: the group with no choice is an open item: still Sent, nothing decided.
    expect(after?.find((s) => s.groupId === lights.id)).toEqual({ groupId: lights.id, versionNo: 1 });

    const events = await decidedEvents();
    expect(events.map((e) => [e.details.groupId, e.details.label, e.details.optionId, e.details.status])).toEqual([
      [beams.id, 'A', beams.options.A, 'archived'],
      [beams.id, 'B', beams.options.B, 'approved'],
      [beams.id, 'C', beams.options.C, 'archived'],
    ]);
    for (const e of events) {
      expect([e.object_type, e.object_id, e.details.projectId]).toEqual(['project', project, project]);
    }

    // Settled "After approval": the approved group is not offered again; the open one still is.
    const composerAfter = await readComposer(db(sender), project);
    expect(composerAfter?.optionGroups?.map((g) => g.id)).toEqual([lights.id]);
    // Nor can a send name it.
    const again = await sendToClient(
      db(sender),
      { projectId: project, note: null, ticks: { renders: [], sheets: [], offers: [], optionGroups: [uploads[0]!] } },
      { env: ENV, requestIp: async () => null, kick: () => {}, emit: async () => undefined },
    );
    expect(again).toEqual({ ok: false, code: 'invalid_input' });
  });

  it('another company cannot read the option statuses', async () => {
    expect(await statusOf(outsider)).toBeNull();
  });
});
