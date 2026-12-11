// EZD-1412 on the local stack (AC-EZD-1412-1 "An action queued on Rev 1 after Rev 2 issues is flagged on reconnect";
// S17 States "Revision conflict on reconnect: queued actions made against an older revision are flagged; a sheet lists
// them with 'Resend against Rev N' or 'Discard' per item, and the office sees them as conflicts"; vault/build/
// assumptions/EZD-1412.md Settled "What 'older revision' means", "Resend and Discard", "Test numbers"; CLAUDE.md rule 4).
// Expected values come from the Settled test numbers: model_version rows Rev 1 and Rev 2 (is_sent), a measurement
// queued on Rev 1 and synced after Rev 2 is flagged: recorded as conflicted, not applied (no field_measurement row),
// answered with made Rev 1 and current Rev 2, and a field_conflict review item 'change:<id>' opened. Resend replaces it
// with an action made on Rev 2 (applied; the old one resent, its item closed). Discard and the office's Mark resolved
// close it too. Another company can neither discard, resolve, replace nor read it.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedFieldPack } from '../../../e2e/fixtures/field-pack';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { readFieldConflicts, resolveFieldConflict } from '../field-conflicts/conflicts';
import { discardFieldAction, syncFieldAction, type SyncBody } from '../outbox/field-actions';
import type { DbClient } from '../storage/objects';

const DEVICE = '55555555-5555-4555-8555-555555555555';
const QUEUED_AT = Date.UTC(2026, 11, 10, 15, 0, 0);
const FOREMAN = [
  'view_projects',
  'check_off_tasks',
  'photo_notes',
  'flag_conflict',
  'send_field_measurement',
];

type Who = { session: Session; appUserId: string };
const db = (w: Who) => w.session.serverDb as unknown as DbClient;

async function memberWith(tenant: string, permissions: string[]): Promise<Who> {
  const m = await createMember({ tenantId: tenant, scope: 'all' });
  await setPermissions(tenant, m.membershipId, permissions as never);
  return { session: await signIn(m.email), appUserId: m.appUserId };
}

const statusOf = async (id: string) =>
  (
    await harnessSql()<
      { status: string }[]
    >`select status from public.offline_change where id = ${id}::uuid`
  )[0]?.status ?? null;

const openItem = async (projectId: string, ref: string) =>
  (
    await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.review_item
      where project_id = ${projectId}::uuid and source = 'field_conflict' and source_ref = ${ref}
        and resolved_at is null`
  )[0]!.n;

const measurements = async (changeId: string) =>
  (
    await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.field_measurement where change_id = ${changeId}::uuid`
  )[0]!.n;

// Numbers a sent version as a permit revision (Rev N).
const issueRev = (tenantId: string, projectId: string, versionId: string, revNo: number) =>
  harnessSql()`
    insert into public.permit_revision (tenant_id, project_id, rev_no, model_version_id)
    values (${tenantId}::uuid, ${projectId}::uuid, ${revNo}, ${versionId}::uuid)`;

let releaseJobQueue: () => Promise<void> = async () => {};
beforeAll(async () => {
  releaseJobQueue = await holdJobQueueShared();
}, 180000);
afterAll(async () => {
  await releaseJobQueue();
});

describe('EZD-1412 Stale actions on reconnect', () => {
  let tA = '';
  let pA = '';
  let rev1 = '';
  let rev2 = '';
  let issue1 = '';
  let issue2 = '';
  let task = '';
  let foreman: Who;
  let foreman2: Who;
  let office: Who;
  let other: Who;
  let pB = '';

  const measurement = (over: Partial<SyncBody> = {}): SyncBody => ({
    id: crypto.randomUUID(),
    deviceId: DEVICE,
    kind: 'measurement',
    ops: {
      issueId: issue1,
      roomId: null,
      objectId: null,
      a: { x: 15, y: 24 },
      b: { x: 51, y: 24 },
      measured: 36.25,
      drawing: 36,
      note: null,
    },
    baseVersionId: rev1,
    queuedAt: QUEUED_AT,
    photo: null,
    ...over,
  });

  beforeAll(async () => {
    tA = await createTenant();
    [pA] = (await createProjects(tA, 1)) as [string];
    foreman = await memberWith(tA, FOREMAN);
    foreman2 = await memberWith(tA, FOREMAN);
    office = await memberWith(tA, ['view_projects', 'edit_model']);
    const tB = await createTenant();
    [pB] = (await createProjects(tB, 1)) as [string];
    other = await memberWith(tB, [...FOREMAN, 'edit_model']);
    // Rev 1 is issued and its pack goes to the phone; then Rev 2 is issued (a later sent version) with its own pack.
    const one = await seedFieldPack(harnessSql(), {
      tenantId: tA,
      projectId: pA,
      rooms: ['Kitchen'],
      taskCount: 1,
    });
    rev1 = one.versionId;
    issue1 = one.issueId;
    task = one.taskIds[0]!;
    await issueRev(tA, pA, rev1, 1);
    const two = await seedFieldPack(harnessSql(), {
      tenantId: tA,
      projectId: pA,
      rooms: ['Kitchen'],
      versionNo: 2,
    });
    rev2 = two.versionId;
    issue2 = two.issueId;
    await issueRev(tA, pA, rev2, 2);
  }, 180000);

  afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  it('AC-EZD-1412-1 a measurement queued on Rev 1 and synced after Rev 2 issues is flagged, not applied', async () => {
    const a = measurement();
    const r = await syncFieldAction(db(foreman), pA, a);
    expect(r).toMatchObject({
      ok: true,
      status: 'conflicted',
      duplicate: false,
      conflict: {
        made: { kind: 'rev', no: 1 },
        current: { kind: 'rev', no: 2 },
        currentVersionId: rev2,
      },
    });
    expect(await statusOf(a.id)).toBe('conflicted');
    expect(await measurements(a.id)).toBe(0);
    expect(await openItem(pA, `change:${a.id}`)).toBe(1);

    // A resend of the same action (the answer was lost) is flagged again, marked a duplicate; nothing more is opened.
    expect(await syncFieldAction(db(foreman), pA, a)).toMatchObject({
      ok: true,
      status: 'conflicted',
      duplicate: true,
      conflict: { made: { kind: 'rev', no: 1 }, current: { kind: 'rev', no: 2 } },
    });
    expect(await openItem(pA, `change:${a.id}`)).toBe(1);

    // The office sees it beside the conflict pins.
    const view = await readFieldConflicts(office.session.serverDb as never, pA);
    expect(view.stale).toEqual([
      expect.objectContaining({
        id: a.id,
        kind: 'measurement',
        made: { kind: 'rev', no: 1 },
        current: { kind: 'rev', no: 2 },
      }),
    ]);
  });

  it('flags an action from a pack stored before EZD-1412 (no version named) by the issue its ops name', async () => {
    const a = measurement({ baseVersionId: null });
    expect(await syncFieldAction(db(foreman), pA, a)).toMatchObject({
      ok: true,
      status: 'conflicted',
    });
    expect(await measurements(a.id)).toBe(0);
    const [row] = await harnessSql()<{ base_version_id: string }[]>`
      select base_version_id from public.offline_change where id = ${a.id}::uuid`;
    expect(row!.base_version_id).toBe(rev1);
  });

  it('applies an action made on the newest sent version, and never flags a pdf_saved', async () => {
    const a = measurement({ baseVersionId: rev2, ops: { ...measurement().ops, issueId: issue2 } });
    expect(await syncFieldAction(db(foreman), pA, a)).toMatchObject({ ok: true, status: 'synced' });
    expect(await statusOf(a.id)).toBe('applied');
    expect(await measurements(a.id)).toBe(1);

    const pdf: SyncBody = {
      ...measurement(),
      kind: 'pdf_saved',
      ops: { issueId: issue1, language: 'en' },
    };
    expect(await syncFieldAction(db(foreman), pA, pdf)).toMatchObject({
      ok: true,
      status: 'synced',
    });
  });

  it('Resend replaces the flagged action with one made on Rev 2, applied; the old one leaves the office list', async () => {
    const old = measurement();
    await syncFieldAction(db(foreman), pA, old);
    const again = measurement({
      baseVersionId: rev2,
      ops: { ...old.ops, issueId: issue2 },
      replaces: old.id,
    });
    expect(await syncFieldAction(db(foreman), pA, again)).toMatchObject({
      ok: true,
      status: 'synced',
    });
    expect(await measurements(again.id)).toBe(1);
    expect(await statusOf(old.id)).toBe('resent');
    expect(await openItem(pA, `change:${old.id}`)).toBe(0);
    // The phone's resend of the old one after that lets it go.
    expect(await syncFieldAction(db(foreman), pA, old)).toMatchObject({
      ok: true,
      status: 'duplicate',
    });
    const view = await readFieldConflicts(office.session.serverDb as never, pA);
    expect(view.stale?.map((s) => s.id)).not.toContain(old.id);
  });

  it('Discard drops a flagged task check: not applied, its item closed', async () => {
    const check: SyncBody = {
      ...measurement(),
      kind: 'task_check',
      ops: { taskId: task, done: true },
    };
    expect(await syncFieldAction(db(foreman), pA, check)).toMatchObject({
      ok: true,
      status: 'conflicted',
    });
    const [t] = await harnessSql()<
      { status: string }[]
    >`select status from public.field_task where id = ${task}::uuid`;
    expect(t!.status).toBe('published');

    // Not someone else's to discard, even in the same company.
    expect(
      await discardFieldAction(db(foreman2), pA, {
        id: check.id,
        kind: 'task_check',
        discard: true,
      }),
    ).toEqual({ ok: false, code: 'project_not_found' });
    expect(await statusOf(check.id)).toBe('conflicted');

    expect(
      await discardFieldAction(db(foreman), pA, {
        id: check.id,
        kind: 'task_check',
        discard: true,
      }),
    ).toEqual({
      ok: true,
    });
    expect(await statusOf(check.id)).toBe('discarded');
    expect(await openItem(pA, `change:${check.id}`)).toBe(0);
    expect(await syncFieldAction(db(foreman), pA, check)).toMatchObject({
      ok: true,
      status: 'duplicate',
    });
  });

  it("the office's Mark resolved closes a flagged action", async () => {
    const a = measurement();
    await syncFieldAction(db(foreman), pA, a);
    expect(await resolveFieldConflict(office.session.serverDb as never, pA, a.id)).toEqual({
      ok: true,
    });
    expect(await statusOf(a.id)).toBe('resolved');
    expect(await openItem(pA, `change:${a.id}`)).toBe(0);
    // Pressed again (another member first): done, nothing changes.
    expect(await resolveFieldConflict(office.session.serverDb as never, pA, a.id)).toEqual({
      ok: true,
    });
    // An applied action is not a conflict.
    const applied = measurement({
      baseVersionId: rev2,
      ops: { ...measurement().ops, issueId: issue2 },
    });
    await syncFieldAction(db(foreman), pA, applied);
    expect(await resolveFieldConflict(office.session.serverDb as never, pA, applied.id)).toEqual({
      ok: false,
      code: 'not_found',
    });
  });

  it("another company can neither read, discard, resolve nor replace a company's flagged action", async () => {
    const a = measurement();
    await syncFieldAction(db(foreman), pA, a);

    const read = await other.session.serverDb.from('offline_change').select('id').eq('id', a.id);
    expect(read.data ?? []).toEqual([]);
    expect(
      await discardFieldAction(db(other), pA, { id: a.id, kind: 'measurement', discard: true }),
    ).toEqual({
      ok: false,
      code: 'project_not_found',
    });
    expect(
      await discardFieldAction(db(other), pB, { id: a.id, kind: 'measurement', discard: true }),
    ).toEqual({
      ok: false,
      code: 'project_not_found',
    });
    expect(await resolveFieldConflict(other.session.serverDb as never, pA, a.id)).toEqual({
      ok: false,
      code: 'not_found',
    });
    expect(await resolveFieldConflict(other.session.serverDb as never, pB, a.id)).toEqual({
      ok: false,
      code: 'not_found',
    });
    const otherIssue = (
      await seedFieldPack(harnessSql(), { tenantId: await tenantOf(pB), projectId: pB })
    ).issueId;
    const steal: SyncBody = {
      ...measurement({ baseVersionId: null, ops: { ...measurement().ops, issueId: otherIssue } }),
      replaces: a.id,
    };
    expect(await syncFieldAction(db(other), pB, steal)).toEqual({
      ok: false,
      code: 'invalid_input',
    });
    expect(await statusOf(a.id)).toBe('conflicted');
    expect(await openItem(pA, `change:${a.id}`)).toBe(1);
  });
});

async function tenantOf(projectId: string): Promise<string> {
  const [row] = await harnessSql()<{ tenant_id: string }[]>`
    select tenant_id from public.project where id = ${projectId}::uuid`;
  return row!.tenant_id;
}
