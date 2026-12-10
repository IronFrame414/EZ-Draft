// EZD-1410 on the local stack (AC-EZD-1410-1 "A pin placed offline syncs with its photo"; S17 Tab: Photo "Camera
// capture, then tap the plan to pin, then add a note. Hidden without Photo notes"; Photo pin "Tap opens photo + note";
// vault/build/assumptions/EZD-1410.md Settled "Capture and pin": the pin is field_pin kind note; CLAUDE.md rule 4: one
// company cannot read or change another company's rows).
// Expected values come from the action sent: the pin is where it was tapped (30, 18) in model inches, on the Kitchen
// chip, with the note typed; its photo is the stored <tenant>/<project>/field-photos/<action id>.jpg (EZD-1402 path);
// created_at is the phone's queued time (the pin was placed offline, before the sync).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedFieldPack } from '../../../e2e/fixtures/field-pack';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  adminDb,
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
import { uploadFile } from '../../lib/storage/upload';
import { readFieldPack } from '../field-pack/read';
import { fieldMeasureRow, startFieldPhoto, syncFieldAction, type SyncBody } from '../outbox/field-actions';
import type { DbClient } from '../storage/objects';
import { pinPhotoUrl } from './pin-photo';

const DEVICE = '55555555-5555-4555-8555-555555555555';
const QUEUED_AT = Date.UTC(2026, 11, 9, 14, 30, 0);
const CREW = ['view_projects', 'check_off_tasks', 'photo_notes', 'flag_conflict'];
const uploaded: string[] = [];

type Who = { session: Session; appUserId: string };
const db = (w: Who) => w.session.serverDb as unknown as DbClient;

async function memberWith(tenant: string, permissions: string[]): Promise<Who> {
  const m = await createMember({ tenantId: tenant, scope: 'all' });
  await setPermissions(tenant, m.membershipId, permissions as never);
  return { session: await signIn(m.email), appUserId: m.appUserId };
}

const recorded = async (id: string) =>
  (await harnessSql()<{ n: number }[]>`select count(*)::int as n from public.offline_change where id = ${id}::uuid`)[0]!
    .n;

let releaseJobQueue: () => Promise<void> = async () => {};
beforeAll(async () => {
  releaseJobQueue = await holdJobQueueShared();
}, 180000);
afterAll(async () => {
  await releaseJobQueue();
});

describe('EZD-1410 Photo pins', () => {
  let tA = '';
  let pA = '';
  let pA2 = '';
  let issue = '';
  let version = '';
  let room = '';
  let issueA2 = '';
  let crew: Who;
  let viewer: Who;
  let other: Who;

  const pinAction = (over: Partial<SyncBody> = {}, ops: Record<string, unknown> = {}): SyncBody => ({
    id: crypto.randomUUID(),
    deviceId: DEVICE,
    kind: 'photo_pin',
    ops: { issueId: issue, roomId: room, xy: { x: 30, y: 18 }, note: 'Outlet behind the fridge', ...ops },
    baseVersionId: null,
    queuedAt: QUEUED_AT,
    photo: 'jpg',
    ...over,
  });

  // The phone's order (field-sync.ts): sign the upload, store the photo, then record the action.
  async function withPhoto(who: Who, project: string, body: SyncBody): Promise<string> {
    const started = await startFieldPhoto(db(who), project, { id: body.id, kind: 'photo_pin', photo: 'jpg' });
    if (!started.ok || started.upload === null) throw new Error('start refused');
    await uploadFile(started.upload, new Blob([new Uint8Array(1500).fill(0xff) as BlobPart]), {
      contentType: 'image/jpeg',
    });
    const path = `${tA}/${project}/field-photos/${body.id}.jpg`;
    uploaded.push(path);
    return path;
  }

  beforeAll(async () => {
    tA = await createTenant();
    [pA, pA2] = (await createProjects(tA, 2)) as [string, string];
    crew = await memberWith(tA, CREW);
    viewer = await memberWith(tA, ['view_projects']);
    const tB = await createTenant();
    await createProjects(tB, 1);
    other = await memberWith(tB, [...CREW, 'send_field_measurement', 'edit_model']);
    const seeded = await seedFieldPack(harnessSql(), { tenantId: tA, projectId: pA, rooms: ['Kitchen'] });
    issue = seeded.issueId;
    version = seeded.versionId;
    room = seeded.rooms[0]!.id;
    issueA2 = (await seedFieldPack(harnessSql(), { tenantId: tA, projectId: pA2 })).issueId;
  }, 180000);

  afterAll(async () => {
    try {
      if (uploaded.length > 0) await adminDb().storage.from('media').remove(uploaded);
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  it('AC-EZD-1410-1 a pin placed offline syncs with its photo as a note pin', async () => {
    const pin = pinAction();
    const path = await withPhoto(crew, pA, pin);
    expect(await syncFieldAction(db(crew), pA, pin)).toMatchObject({ ok: true, status: 'synced' });

    const rows = await harnessSql()`select * from public.field_pin where change_id = ${pin.id}::uuid`;
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row).toMatchObject({
      tenant_id: tA,
      project_id: pA,
      kind: 'note',
      status: 'open',
      xy: { x: 30, y: 18 },
      room_id: room,
      object_id: null,
      note: 'Outlet behind the fridge',
      photo_path: path,
      measured: null,
      drawing: null,
      delta: null,
      created_by: crew.appUserId,
      base_version_id: version,
      field_pack_issue_id: issue,
    });
    expect((row.created_at as Date).getTime()).toBe(QUEUED_AT);
    expect(await fieldMeasureRow(db(crew), 'photo_pin', pin.id)).toEqual({ id: row.id, photo: path });

    // The resend after a lost answer: duplicate, still one pin.
    expect(await syncFieldAction(db(crew), pA, pin)).toMatchObject({ ok: true, status: 'duplicate' });
    expect(await harnessSql()`select id from public.field_pin where change_id = ${pin.id}::uuid`).toHaveLength(1);

    // The pack carries the pin for the plan (offline too); the photo opens on a tap through a short signed link.
    const view = await readFieldPack(db(viewer) as never, pA);
    const shown = view?.pack?.pins?.find((p) => p.id === row.id);
    expect(shown).toMatchObject({
      id: row.id,
      changeId: pin.id,
      xy: { x: 30, y: 18 },
      roomId: room,
      note: 'Outlet behind the fridge',
      photo: true,
      at: new Date(QUEUED_AT).toISOString().replace('Z', '+00:00').replace('.000', ''),
    });
    const url = await pinPhotoUrl(db(viewer), pA, row.id as string);
    expect(url.ok).toBe(true);
    if (url.ok) {
      expect(url.url).toContain(`field-photos/${pin.id}.jpg`);
      const res = await fetch(url.url);
      expect(res.status).toBe(200);
      expect((await res.arrayBuffer()).byteLength).toBe(1500);
    }
  });

  it('a pin with no note, placed on All (no room) and with no pack named, is kept as such', async () => {
    const pin = pinAction({}, { issueId: null, roomId: null, note: null });
    await withPhoto(crew, pA, pin);
    expect(await syncFieldAction(db(crew), pA, pin)).toMatchObject({ ok: true, status: 'synced' });
    const [row] = await harnessSql()`
      select kind, note, room_id, field_pack_issue_id, base_version_id from public.field_pin
      where change_id = ${pin.id}::uuid`;
    expect(row).toEqual({ kind: 'note', note: null, room_id: null, field_pack_issue_id: null, base_version_id: null });
  });

  it('a photo pin with no stored photo is refused and nothing is recorded', async () => {
    const pin = pinAction();
    expect(await syncFieldAction(db(crew), pA, pin)).toEqual({ ok: false, code: 'photo_missing' });
    expect(await recorded(pin.id)).toBe(0);
    expect(await syncFieldAction(db(crew), pA, pinAction({ photo: null }))).toEqual({
      ok: false,
      code: 'invalid_input',
    });
  });

  it.each([
    ['an extra key', { objectId: null }],
    ['a point that is not a point', { xy: { x: 30 } }],
    ['a point too far out', { xy: { x: 2_000_000, y: 0 } }],
    ['an empty note', { note: '' }],
    ['a note over 1000 characters', { note: 'x'.repeat(1001) }],
    ['a room that is not an id', { roomId: 'kitchen' }],
    ['an issue of another project', { issueId: '' }],
  ])('ops with %s are refused (22023) and nothing is recorded', async (_name, ops) => {
    const pin = pinAction({}, 'issueId' in ops && ops.issueId === '' ? { issueId: issueA2 } : ops);
    await withPhoto(crew, pA, pin);
    expect(await syncFieldAction(db(crew), pA, pin)).toEqual({ ok: false, code: 'invalid_input' });
    expect(await recorded(pin.id)).toBe(0);
    expect(await harnessSql()`select id from public.field_pin where change_id = ${pin.id}::uuid`).toEqual([]);
  });

  it('a member without Photo notes cannot place a pin', async () => {
    const pin = pinAction();
    expect(await startFieldPhoto(db(viewer), pA, { id: pin.id, kind: 'photo_pin', photo: 'jpg' })).toEqual({
      ok: false,
      code: 'permission_denied',
    });
    expect(await syncFieldAction(db(viewer), pA, pin)).toEqual({ ok: false, code: 'permission_denied' });
  });

  it("another company's member neither reads the pin nor opens its photo", async () => {
    const pin = pinAction();
    await withPhoto(crew, pA, pin);
    expect(await syncFieldAction(db(crew), pA, pin)).toMatchObject({ ok: true, status: 'synced' });
    const [row] = await harnessSql()<{ id: string }[]>`select id from public.field_pin where change_id = ${pin.id}::uuid`;
    const seen = await db(other).from('field_pin').select('id').eq('id', row!.id);
    expect(seen.data).toEqual([]);
    expect(await pinPhotoUrl(db(other), pA, row!.id)).toEqual({ ok: false, code: 'pin_not_found' });
    // And cannot place one on it.
    expect(
      await startFieldPhoto(db(other), pA, { id: crypto.randomUUID(), kind: 'photo_pin', photo: 'jpg' }),
    ).toEqual({ ok: false, code: 'project_not_found' });
  });

  it('a pin of another project of the company is not found under this one', async () => {
    const pin = pinAction();
    await withPhoto(crew, pA, pin);
    await syncFieldAction(db(crew), pA, pin);
    const [row] = await harnessSql()<{ id: string }[]>`select id from public.field_pin where change_id = ${pin.id}::uuid`;
    expect(await pinPhotoUrl(db(crew), pA2, row!.id)).toEqual({ ok: false, code: 'pin_not_found' });
  });

  // CLAUDE.md rule 4, the EZD-006 harness: a note pin of company A is invisible and unwritable to company B's member.
  describeTenantIsolation('field_pin', {
    makeRow: (t, ctx) => ({
      tenant_id: t,
      project_id: ctx.projectIds[0],
      xy: { x: 30, y: 18 },
      kind: 'note',
      photo_path: `${t}/${ctx.projectIds[0]}/field-photos/${crypto.randomUUID()}.jpg`,
      created_by: ctx.member.appUserId,
      created_at: new Date(QUEUED_AT).toISOString(),
      note: 'n',
    }),
    update: { note: 'changed' },
  });
});
