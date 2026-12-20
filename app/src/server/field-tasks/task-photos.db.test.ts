// EZD-2116 on the local stack (AC-EZD-2116-1 "A task with 2 synced photos shows 2 thumbnails ... a click opens the
// photo full size through a signed link of limited life"; AC-EZD-2116-3 "a member of another company, or one outside
// the project's scope, gets no photo and no signed link"; S22 inspector "photos"; S17 Task row). Expected values come
// from the actions sent: two task_photo actions synced by the crew member, oldest first, each photo stored at
// <tenant>/<project>/field-photos/<action id>.<ext> (EZD-1402 path) with the bytes uploaded (1200 and 900 bytes); a
// link lives TASK_PHOTO_SECONDS (300 s, as a photo pin's, EZD-1410). No new table or storage policy: field_task's and
// the media bucket's RLS decide, and this file proves it for the read.
// AC-EZD-2116-4 ("The gate passes.") is the gate itself, `node scripts/check.mjs`: its test step runs this file, the
// route and unit tests, and its e2e step runs e2e/ezd-2116-task-photos.spec.ts.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedFieldPack } from '../../../e2e/fixtures/field-pack';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../test-harness/permissions/grant';
import { recordSignedAsks, signedLinkSpan, spanFitsAsk } from '../../../test-harness/storage/signed-links';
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
import { uploadFile } from '../../lib/storage/upload';
import { startFieldPhoto, syncFieldAction } from '../outbox/field-actions';
import type { DbClient } from '../storage/objects';
import { TASK_PHOTO_SECONDS, taskPhotoUrl, taskPhotos } from './task-photos';

const DEVICE = '66666666-6666-4666-8666-666666666666';
const FIRST_AT = Date.UTC(2026, 11, 14, 9, 0, 0);
const SECOND_AT = Date.UTC(2026, 11, 14, 9, 5, 0);
const CREW = ['view_projects', 'check_off_tasks', 'photo_notes'];
const uploaded: string[] = [];

type Who = { session: Session; appUserId: string };
const db = (w: Who) => w.session.serverDb as unknown as DbClient;

let releaseJobQueue: () => Promise<void> = async () => {};
beforeAll(async () => {
  releaseJobQueue = await holdJobQueueShared();
}, 180000);
afterAll(async () => {
  await releaseJobQueue();
});

describe('EZD-2116 field task photos', () => {
  let tA = '';
  let pA = '';
  let pA2 = '';
  let task = '';
  let draft = '';
  let crew: Who;
  let viewer: Who;
  let listedElsewhere: Who;
  let other: Who;
  const changes: string[] = [];

  async function memberWith(
    tenant: string,
    permissions: string[],
    scope: 'all' | 'listed' = 'all',
    listed: string[] = [],
  ): Promise<Who> {
    const m = await createMember({ tenantId: tenant, scope, listed });
    await setPermissions(tenant, m.membershipId, permissions as never);
    return { session: await signIn(m.email), appUserId: m.appUserId };
  }

  // The phone's order (field-sync.ts): sign the upload, store the photo, then record the action.
  async function sendPhoto(ext: 'jpg' | 'png', bytes: number, queuedAt: number): Promise<string> {
    const id = crypto.randomUUID();
    const started = await startFieldPhoto(db(crew), pA, { id, kind: 'task_photo', photo: ext });
    if (!started.ok || started.upload === null) throw new Error('start refused');
    uploaded.push(`${tA}/${pA}/field-photos/${id}.${ext}`);
    await uploadFile(started.upload, new Blob([new Uint8Array(bytes).fill(0xab) as BlobPart]), {
      contentType: ext === 'jpg' ? 'image/jpeg' : 'image/png',
    });
    const r = await syncFieldAction(db(crew), pA, {
      id,
      deviceId: DEVICE,
      kind: 'task_photo',
      ops: { taskId: task },
      baseVersionId: null,
      queuedAt,
      photo: ext,
    });
    expect(r).toMatchObject({ ok: true, status: 'synced' });
    return id;
  }

  beforeAll(async () => {
    tA = await createTenant();
    [pA, pA2] = await createProjects(tA, 2);
    crew = await memberWith(tA, CREW);
    viewer = await memberWith(tA, ['view_projects']);
    listedElsewhere = await memberWith(tA, ['view_projects'], 'listed', [pA2!]);
    const tB = await createTenant();
    other = await memberWith(tB, [...CREW, 'edit_field_tasks']);
    const seeded = await seedFieldPack(harnessSql(), {
      tenantId: tA,
      projectId: pA!,
      rooms: ['Kitchen'],
      tasks: [
        { text: 'Remove upper cabinets', phase: 'Demo', phasePosition: 0, position: 0 },
        { text: 'A draft', phase: 'Demo', phasePosition: 0, position: 1, status: 'draft' },
      ],
    });
    [task, draft] = seeded.taskIds as [string, string];
    changes.push(await sendPhoto('jpg', 1200, FIRST_AT));
    changes.push(await sendPhoto('png', 900, SECOND_AT));
  }, 180000);

  afterAll(async () => {
    try {
      if (uploaded.length > 0) await adminDb().storage.from('media').remove(uploaded);
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  it('AC-EZD-2116-1 a task with 2 synced photos lists both, oldest first, as signed links to the stored files', async () => {
    const r = await taskPhotos(db(viewer), pA, task);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.photos.map((p) => p.changeId)).toEqual(changes);
    expect(r.photos.map((p) => Date.parse(p.at))).toEqual([FIRST_AT, SECOND_AT]);
    expect(r.photos[0]!.url).toContain(`field-photos/${changes[0]}.jpg`);
    expect(r.photos[1]!.url).toContain(`field-photos/${changes[1]}.png`);
    const sizes = await Promise.all(
      r.photos.map(async (p) => {
        const res = await fetch(p.url);
        expect(res.status).toBe(200);
        return (await res.arrayBuffer()).byteLength;
      }),
    );
    expect(sizes).toEqual([1200, 900]);
  });

  it('AC-EZD-2116-1 opening one photo gives a fresh signed link of limited life to that file', async () => {
    // EZD-2202: the seconds asked for are recorded at the storage-js call; the token's exp - iat can be one more
    // when the Storage service's two clock reads straddle a second (test-harness/storage/signed-links.ts).
    const rec = recordSignedAsks(db(viewer));
    let r: Awaited<ReturnType<typeof taskPhotoUrl>>;
    try {
      r = await taskPhotoUrl(db(viewer), pA, task, changes[1]!);
    } finally {
      rec.restore();
    }
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.url).toContain(`field-photos/${changes[1]}.png`);
    // The link is asked for TASK_PHOTO_SECONDS, and its token's expiry matches that ask.
    expect(rec.asked).toEqual([TASK_PHOTO_SECONDS]);
    expect(spanFitsAsk(signedLinkSpan(r.url), TASK_PHOTO_SECONDS)).toBe(true);
    expect(TASK_PHOTO_SECONDS).toBe(300);
    expect((await fetch(r.url)).status).toBe(200);
    // A change id the task does not have opens nothing.
    expect(await taskPhotoUrl(db(viewer), pA, task, crypto.randomUUID())).toEqual({
      ok: false,
      code: 'photo_not_found',
    });
  });

  it('AC-EZD-2116-3 a member of another company gets no photo and no signed link', async () => {
    expect(await taskPhotos(db(other), pA, task)).toEqual({ ok: false, code: 'task_not_found' });
    expect(await taskPhotoUrl(db(other), pA, task, changes[0]!)).toEqual({ ok: false, code: 'task_not_found' });
    // Nor can they sign the stored file directly.
    const signed = await db(other)
      .storage.from('media')
      .createSignedUrl(`${tA}/${pA}/field-photos/${changes[0]}.jpg`, 60);
    expect(signed.data).toBeNull();
  });

  it('AC-EZD-2116-3 a member of the company outside the project scope gets no photo and no signed link', async () => {
    expect(await taskPhotos(db(listedElsewhere), pA, task)).toEqual({ ok: false, code: 'task_not_found' });
    expect(await taskPhotoUrl(db(listedElsewhere), pA, task, changes[0]!)).toEqual({
      ok: false,
      code: 'task_not_found',
    });
    const signed = await db(listedElsewhere)
      .storage.from('media')
      .createSignedUrl(`${tA}/${pA}/field-photos/${changes[0]}.jpg`, 60);
    expect(signed.data).toBeNull();
  });

  it('a task of another project, or a draft, is not found', async () => {
    expect(await taskPhotos(db(viewer), pA2, task)).toEqual({ ok: false, code: 'task_not_found' });
    expect(await taskPhotos(db(viewer), pA, draft)).toEqual({ ok: false, code: 'task_not_found' });
  });

  it('a photo entry naming another project path is never signed', async () => {
    const foreign = `${tA}/${pA2}/field-photos/${crypto.randomUUID()}.jpg`;
    await harnessSql()`
      update public.field_task
      set photos = photos || jsonb_build_array(jsonb_build_object('path', ${foreign}::text,
        'changeId', ${crypto.randomUUID()}::text, 'at', now()))
      where id = ${task}::uuid`;
    const r = await taskPhotos(db(viewer), pA, task);
    expect(r.ok && r.photos.map((p) => p.changeId)).toEqual(changes);
  });
});
