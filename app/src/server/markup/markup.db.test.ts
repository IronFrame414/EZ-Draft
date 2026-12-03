// EZD-907 on the local stack (S11 Permissions "Add clouds, arrows, dims, text: Add markup, plus edit lock. Comments:
// Add markup, no lock needed"; S11 Decision 6; 13a R24 #16; CLAUDE.md rule 4; AC-EZD-907-1, AC-EZD-907-2;
// vault/build/assumptions/EZD-907.md Settled "The markup table", "The lock rule on the server", "Delete and edit",
// "Comment pin number and bubble", "AC tests").
// - AC-907-1: user B holds the lock and user A (Add markup) adds a comment, which saves.
// - AC-907-2: a cloud from A gets stale_lock_epoch; once A holds the lock the cloud saves.
// - Comments are numbered 1..n per reference across its versions; a delete does not renumber.
// - A comment's text is edited or deleted by its author or by Edit model, with no lock; a cloud delete needs the lock.
// - Without Add markup nothing is added; another company can neither read nor change a project's markup.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  removeSeededReference,
  seedReadyReference,
  type SeededReference,
} from '../../../test-harness/reference/seed';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Member,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { describeTenantIsolation } from '../../../test-harness/rls/isolation';
import { addMarkup, deleteMarkup, editMarkupComment, listMarkups } from './markup';

type Db = Parameters<typeof addMarkup>[0];
const db = (s: Session) => s.serverDb as unknown as Db;

const CLOUD = { kind: 'cloud', a: { x: 0, y: 0 }, b: { x: 48, y: 24 } };
const PIN = { kind: 'comment', at: { x: 12, y: 12 } };

describe('EZD-907 markup', () => {
  let release: () => Promise<void>;
  let tA = '';
  let pA = '';
  let a: Member;
  let b: Member;
  let asA: Session;
  let asB: Session;
  let viewer: Session;
  let outsider: Session;
  let seeded: SeededReference;
  let version2 = '';

  const holdLock = async (who: Member, epoch: number) => {
    await harnessSql()`
      insert into public.edit_lock (project_id, tenant_id, holder_app_user_id, lock_epoch, since)
      values (${pA}::uuid, ${tA}::uuid, ${who.appUserId}::uuid, ${epoch}, now())
      on conflict (project_id) do update set holder_app_user_id = excluded.holder_app_user_id,
        lock_epoch = excluded.lock_epoch, since = excluded.since`;
  };
  const count = async () =>
    Number(
      (
        await harnessSql()<{ n: string }[]>`
          select count(*) as n from public.markup where project_id = ${pA}::uuid`
      )[0].n,
    );

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    [pA] = await createProjects(tA, 1);
    a = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, a.membershipId, ['view_projects', 'add_markup']);
    asA = await signIn(a.email);
    b = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, b.membershipId, ['view_projects', 'edit_model', 'add_markup']);
    asB = await signIn(b.email);
    const v = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, v.membershipId, ['view_projects']);
    viewer = await signIn(v.email);
    const tB = await createTenant();
    await createProjects(tB, 1);
    const out = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tB, out.membershipId, ['view_projects', 'edit_model', 'add_markup']);
    outsider = await signIn(out.email);
    seeded = await seedReadyReference(adminDb(), { tenantId: tA, projectId: pA });
    // A second version of the same reference (EZD-908): markup follows the reference, not the version.
    const [row] = await harnessSql()<{ id: string }[]>`
      with r as (select * from public.reference_drawing where id = ${seeded.referenceId}::uuid),
      n as (select gen_random_uuid() as id),
      sf as (
        insert into public.source_file (id, tenant_id, project_id, kind, storage_path, original_name, content_type,
          size_bytes, uploaded_at)
        select n.id, r.tenant_id, r.project_id, 'dxf', r.tenant_id || '/' || r.project_id || '/' || n.id,
          'v2.dxf', 'image/vnd.dxf', 1, now()
        from r, n
        returning id
      )
      insert into public.reference_drawing (tenant_id, project_id, source_file_id, reference_id, version_no,
        is_current, status, error)
      select r.tenant_id, r.project_id, sf.id, r.reference_id, 2, false, 'failed', 'test_version'
      from r, sf
      returning id`;
    version2 = row.id;
  }, 180000);

  afterAll(async () => {
    try {
      if (pA) await harnessSql()`delete from public.markup where project_id = ${pA}::uuid`;
      if (version2)
        await harnessSql()`delete from public.reference_drawing where id = ${version2}::uuid`;
      if (seeded) await removeSeededReference(adminDb(), seeded);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('AC-EZD-907-1 a comment is added while another user holds the lock', async () => {
    await holdLock(b, 4);
    const r = await addMarkup(db(asA), {
      projectId: pA,
      referenceId: seeded.referenceId,
      kind: 'comment',
      geometry: PIN,
      text: '  Check this header  ',
      lockEpoch: null,
    });
    expect(r).toMatchObject({ ok: true, number: 1 });
    const list = await listMarkups(db(asA), pA, seeded.referenceId);
    expect(list).toHaveLength(1);
    expect(list?.[0]).toMatchObject({
      kind: 'comment',
      number: 1,
      text: 'Check this header',
      authorId: a.appUserId,
      geometry: PIN,
    });
  });

  it('AC-EZD-907-2 a cloud is refused without the lock and saved with it', async () => {
    await holdLock(b, 4);
    const before = await count();
    const refused = await addMarkup(db(asA), {
      projectId: pA,
      referenceId: seeded.referenceId,
      kind: 'cloud',
      geometry: CLOUD,
      text: null,
      lockEpoch: 4,
    });
    expect(refused).toEqual({ ok: false, code: 'stale_lock_epoch' });
    expect(await count()).toBe(before);

    await holdLock(a, 5);
    // A moved epoch is refused too.
    expect(
      await addMarkup(db(asA), {
        projectId: pA,
        referenceId: seeded.referenceId,
        kind: 'cloud',
        geometry: CLOUD,
        text: null,
        lockEpoch: 4,
      }),
    ).toEqual({ ok: false, code: 'stale_lock_epoch' });
    const saved = await addMarkup(db(asA), {
      projectId: pA,
      referenceId: seeded.referenceId,
      kind: 'cloud',
      geometry: CLOUD,
      text: null,
      lockEpoch: 5,
    });
    expect(saved).toMatchObject({ ok: true, number: null });
    expect(await count()).toBe(before + 1);
  });

  it('EZD-907 comments are numbered per reference across its versions, and a delete does not renumber', async () => {
    const add = (s: Session, ref: string) =>
      addMarkup(db(s), {
        projectId: pA,
        referenceId: ref,
        kind: 'comment',
        geometry: PIN,
        text: 'note',
        lockEpoch: null,
      });
    const two = await add(asB, version2);
    expect(two).toMatchObject({ ok: true, number: 2 });
    const three = await add(asA, seeded.referenceId);
    expect(three).toMatchObject({ ok: true, number: 3 });
    if (!three.ok) throw new Error('unreachable');
    expect(
      await deleteMarkup(db(asA), { projectId: pA, markupId: three.id, lockEpoch: null }),
    ).toEqual({
      ok: true,
    });
    expect(await add(asA, seeded.referenceId)).toMatchObject({ ok: true, number: 4 });
    // Both versions list the same markup.
    const v1 = await listMarkups(db(asA), pA, seeded.referenceId);
    const v2 = await listMarkups(db(asA), pA, version2);
    expect(v1?.map((m) => m.id)).toEqual(v2?.map((m) => m.id));
    expect(v1?.filter((m) => m.kind === 'comment').map((m) => m.number)).toEqual([1, 2, 4]);
  });

  it('EZD-907 a comment is edited or deleted by its author or Edit model, with no lock', async () => {
    await holdLock(b, 6);
    const mine = await addMarkup(db(asA), {
      projectId: pA,
      referenceId: seeded.referenceId,
      kind: 'comment',
      geometry: PIN,
      text: 'by A',
      lockEpoch: null,
    });
    const theirs = await addMarkup(db(asB), {
      projectId: pA,
      referenceId: seeded.referenceId,
      kind: 'comment',
      geometry: PIN,
      text: 'by B',
      lockEpoch: null,
    });
    if (!mine.ok || !theirs.ok) throw new Error('add failed');
    // A (no Edit model) edits their own, not B's.
    expect(
      await editMarkupComment(db(asA), { projectId: pA, markupId: mine.id, text: ' changed ' }),
    ).toEqual({
      ok: true,
    });
    expect(
      await editMarkupComment(db(asA), { projectId: pA, markupId: theirs.id, text: 'x' }),
    ).toEqual({
      ok: false,
      code: 'permission_denied',
    });
    expect(
      await deleteMarkup(db(asA), { projectId: pA, markupId: theirs.id, lockEpoch: null }),
    ).toEqual({
      ok: false,
      code: 'permission_denied',
    });
    // B (Edit model) may change A's comment.
    expect(
      await editMarkupComment(db(asB), { projectId: pA, markupId: mine.id, text: 'by B now' }),
    ).toEqual({
      ok: true,
    });
    const [row] = await harnessSql()<{ text: string }[]>`
      select text from public.markup where id = ${mine.id}::uuid`;
    expect(row.text).toBe('by B now');
    expect(
      await deleteMarkup(db(asB), { projectId: pA, markupId: mine.id, lockEpoch: null }),
    ).toEqual({
      ok: true,
    });
    expect(
      await editMarkupComment(db(asB), { projectId: pA, markupId: theirs.id, text: '   ' }),
    ).toEqual({
      ok: false,
      code: 'invalid_input',
    });
  });

  it('EZD-907 a cloud delete needs Add markup and the lock', async () => {
    await holdLock(a, 7);
    const c = await addMarkup(db(asA), {
      projectId: pA,
      referenceId: seeded.referenceId,
      kind: 'cloud',
      geometry: CLOUD,
      text: null,
      lockEpoch: 7,
    });
    if (!c.ok) throw new Error('add failed');
    await holdLock(b, 8);
    expect(await deleteMarkup(db(asA), { projectId: pA, markupId: c.id, lockEpoch: 7 })).toEqual({
      ok: false,
      code: 'stale_lock_epoch',
    });
    expect(await deleteMarkup(db(asB), { projectId: pA, markupId: c.id, lockEpoch: 8 })).toEqual({
      ok: true,
    });
  });

  it('EZD-907 without Add markup nothing is added; text and kinds are checked', async () => {
    const before = await count();
    expect(
      await addMarkup(db(viewer), {
        projectId: pA,
        referenceId: seeded.referenceId,
        kind: 'comment',
        geometry: PIN,
        text: 'no',
        lockEpoch: null,
      }),
    ).toEqual({ ok: false, code: 'permission_denied' });
    expect(
      await addMarkup(db(asA), {
        projectId: pA,
        referenceId: seeded.referenceId,
        kind: 'comment',
        geometry: PIN,
        text: '   ',
        lockEpoch: null,
      }),
    ).toEqual({ ok: false, code: 'invalid_input' });
    expect(
      await addMarkup(db(asA), {
        projectId: pA,
        referenceId: seeded.referenceId,
        kind: 'comment',
        geometry: PIN,
        text: 'x'.repeat(1001),
        lockEpoch: null,
      }),
    ).toEqual({ ok: false, code: 'invalid_input' });
    expect(
      await addMarkup(db(asA), {
        projectId: pA,
        referenceId: seeded.referenceId,
        kind: 'cabinet_tag' as 'cloud',
        geometry: PIN,
        text: null,
        lockEpoch: null,
      }),
    ).toEqual({ ok: false, code: 'invalid_input' });
    // A direct insert is refused (no write policy).
    const { error } = await asA.serverDb.from('markup').insert({
      tenant_id: tA,
      project_id: pA,
      target: 'reference',
      target_id: seeded.referenceId,
      kind: 'arrow',
      geometry: {},
    });
    expect(error?.code).toBe('42501');
    expect(await count()).toBe(before);
  });

  it('EZD-907 another company can neither read nor change the markup (CLAUDE.md rule 4)', async () => {
    const [m] = await harnessSql()<{ id: string }[]>`
      select id from public.markup where project_id = ${pA}::uuid order by created_at limit 1`;
    expect(await listMarkups(db(outsider), pA, seeded.referenceId)).toBeNull();
    const { data } = await outsider.serverDb.from('markup').select('id').eq('id', m.id);
    expect(data).toEqual([]);
    expect(
      await addMarkup(db(outsider), {
        projectId: pA,
        referenceId: seeded.referenceId,
        kind: 'comment',
        geometry: PIN,
        text: 'x',
        lockEpoch: null,
      }),
    ).toEqual({ ok: false, code: 'not_found' });
    expect(
      await deleteMarkup(db(outsider), { projectId: pA, markupId: m.id, lockEpoch: 0 }),
    ).toEqual({
      ok: false,
      code: 'not_found',
    });
    expect(
      await editMarkupComment(db(outsider), { projectId: pA, markupId: m.id, text: 'x' }),
    ).toEqual({
      ok: false,
      code: 'not_found',
    });
  });

  describeTenantIsolation('markup', {
    makeRow: (tenantId, ctx) => ({
      tenant_id: tenantId,
      project_id: ctx.projectIds[0],
      target: 'reference',
      target_id: '00000000-0000-4000-8000-000000000907',
      kind: 'comment',
      geometry: { kind: 'comment', at: { x: 1, y: 2 } },
      text: 'Josh note',
      number: 1,
      author_app_user_id: ctx.member.appUserId,
    }),
  });
});
