// EZD-1421 on the local stack, stub email transport (S22 Field tasks Controls "Issue field pack: Freezes the current
// sheets, published tasks and finishes into a field_pack_issue tied to the current version; notifies the assigned crew
// 'New field pack issued' (in-app and email with Copy link)"; Rules "Needs at least one published task or a sent
// version"; Permissions "Issue field pack: Edit field tasks", no edit lock; Decisions 4 "Issue notifies only users
// assigned to the project (membership scope)"; 07 field_pack.issued; assumptions EZD-1421 Settled "Who gets the
// notification": active members whose scope is Listed and lists this project, except the issuer; "Spanish
// notification for crew"; AC-EZD-1421-1 a Crew user assigned to the project gets the notification and sees the new
// tasks; AC-EZD-1421-2 an unassigned user gets nothing; CLAUDE.md rule 4: one company cannot issue or read another
// company's pack). Holds the shared job-queue lock; every runJobs call passes onlyTenantId.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
  type Member,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { clearStubOutbox, readStubOutbox } from '../email/test-harness/stub-transport';
import { runJobs } from '../jobs/runner';
import { issueFieldPack } from './issue';
import { readFieldPack } from './read';

const ROOM = '11111111-1111-4111-8111-111111111111';

describe('EZD-1421 Issue field pack', () => {
  let release: () => Promise<void>;
  let tA = '';
  let pA = '';
  let pOther = '';
  let pEmpty = '';
  let pSent = '';
  let pB = '';
  let office: Member;
  let crew: Member;
  let crewEs: Member;
  let unassigned: Member;
  let allScope: Member;
  let viewer: Member;
  let sOffice: Session;
  let sCrew: Session;
  let sViewer: Session;
  let sB: Session;
  let ids: Record<string, string> = {};
  let vOld = '';
  let vNew = '';

  const notifications = async (userId: string, projectId = pA) =>
    harnessSql()<{ id: string; kind: string; link: string; in_app: boolean }[]>`
      select id, kind, link, in_app from public.notification
      where user_id = ${userId}::uuid and project_id = ${projectId}::uuid`;

  const emailJobs = async (notificationId: string) =>
    harnessSql()<{ id: string }[]>`
      select id from public.job
      where kind = 'notification_email' and payload ->> 'notificationId' = ${notificationId}`;

  const version = async (projectId: string, at: string, sent = false) =>
    (
      await harnessSql()<{ id: string }[]>`
        insert into public.model_version
          (project_id, tenant_id, model_json, schema_version, created_at, is_sent, version_no, sent_at)
        values (${projectId}::uuid, ${tA}::uuid,
          ${harnessSql().json({
            objects: [
              {
                id: ROOM,
                type: 'room',
                schema_version: 1,
                data: { attributes: { name: 'Kitchen' } },
              },
            ],
          })},
          1, ${at}::timestamptz, ${sent}, ${sent ? 1 : null}, ${sent ? at : null}::timestamptz)
        returning id`
    )[0]!.id;

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    [pA, pOther, pEmpty, pSent] = await createProjects(tA, 4);
    office = await createMember({ tenantId: tA, scope: 'all' });
    crew = await createMember({ tenantId: tA, scope: 'listed', listed: [pA, pSent] });
    crewEs = await createMember({ tenantId: tA, scope: 'listed', listed: [pA] });
    unassigned = await createMember({ tenantId: tA, scope: 'listed', listed: [pOther] });
    allScope = await createMember({ tenantId: tA, scope: 'all' });
    viewer = await createMember({ tenantId: tA, scope: 'all' });
    const gone = await createMember({
      tenantId: tA,
      scope: 'listed',
      listed: [pA],
      status: 'deactivated',
    });
    await setPermissions(tA, office.membershipId, ['view_projects', 'edit_field_tasks']);
    for (const m of [crew, crewEs, unassigned, allScope, viewer])
      await setPermissions(tA, m.membershipId, ['view_projects', 'check_off_tasks']);
    await harnessSql()`update public.app_user set language = 'es' where id = ${crewEs.appUserId}::uuid`;
    void gone;
    sOffice = await signIn(office.email);
    sCrew = await signIn(crew.email);
    sViewer = await signIn(viewer.email);

    const tB = await createTenant();
    [pB] = await createProjects(tB, 1);
    const b = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tB, b.membershipId, ['view_projects', 'edit_field_tasks']);
    sB = await signIn(b.email);

    const sql = harnessSql();
    await sql`update public.project set name = 'Kitchen remodel' where id = ${pA}::uuid`;
    vOld = await version(pA, '2026-11-01T10:00:00Z');
    vNew = await version(pA, '2026-11-02T10:00:00Z');
    await version(pSent, '2026-11-01T10:00:00Z', true);

    const seed = (text: string, position: number, status: string, projectId = pA) => ({
      tenant_id: tA,
      project_id: projectId,
      room_id: ROOM,
      room: 'Kitchen',
      phase: 'Rough-in',
      phase_position: 1,
      position,
      text_en: text,
      status,
    });
    const { data, error } = await adminDb()
      .from('field_task')
      .insert([
        seed('Run the dishwasher circuit', 0, 'published'),
        seed('Set the range outlet', 1, 'draft'),
        seed('Move the sink drain', 2, 'done'),
        seed('Only a draft here', 0, 'draft', pEmpty),
      ])
      .select('id, text_en');
    expect(error).toBeNull();
    ids = Object.fromEntries((data ?? []).map((r) => [r.text_en, r.id]));
  }, 180000);

  afterAll(async () => {
    try {
      if (tA) await harnessSql()`delete from public.job where tenant_id = ${tA}::uuid`;
      await cleanup();
      await closeHarness();
    } finally {
      await release();
    }
  }, 180000);

  it('AC-EZD-1421-1 the assigned crew gets the notification and sees the new tasks; AC-EZD-1421-2 others get nothing', async () => {
    // Before the issue the crew has no pack.
    expect((await readFieldPack(sCrew.serverDb as never, pA))?.pack).toBeNull();

    const r = await issueFieldPack(sOffice.serverDb as never, pA, '203.0.113.7');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // Two Listed members list the project: crew and crewEs. The issuer, the All projects members, the member listing
    // another project and the deactivated member are not notified.
    expect(r.value.notified).toBe(2);
    expect(r.value.modelVersionId).toBe(vNew);

    const [row] = await harnessSql()<
      { model_version_id: string; task_ids: string[]; issued_by: string; tenant_id: string }[]
    >`select model_version_id, task_ids, issued_by, tenant_id from public.field_pack_issue
      where id = ${r.value.issueId}::uuid`;
    expect(row!.model_version_id).toBe(vNew);
    expect(row!.issued_by).toBe(office.appUserId);
    expect(row!.tenant_id).toBe(tA);
    // Published and done tasks, never drafts (S22 Decisions 2).
    expect([...row!.task_ids].sort()).toEqual(
      [ids['Run the dishwasher circuit']!, ids['Move the sink drain']!].sort(),
    );

    const mine = await notifications(crew.appUserId);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.kind).toBe('field_pack_issued');
    expect(mine[0]!.link).toBe(`/projects/${pA}/field`);
    expect(mine[0]!.in_app).toBe(true);
    expect(await emailJobs(mine[0]!.id)).toHaveLength(1);
    // The crew reads it in their own bell.
    const bell = await sCrew.serverDb.from('notification').select('id, kind').eq('project_id', pA);
    expect(bell.error).toBeNull();
    expect(bell.data?.map((n) => n.kind)).toEqual(['field_pack_issued']);

    // The crew's field pack now holds the new tasks.
    const view = await readFieldPack(sCrew.serverDb as never, pA);
    expect(view?.pack?.issueId).toBe(r.value.issueId);
    expect(view?.pack?.tasks?.map((t) => t.textEn)).toEqual([
      'Run the dishwasher circuit',
      'Move the sink drain',
    ]);
    expect(view?.pack?.openTasks).toBe(1);

    expect(await notifications(crewEs.appUserId)).toHaveLength(1);
    expect(await notifications(unassigned.appUserId)).toEqual([]);
    expect(await notifications(allScope.appUserId)).toEqual([]);
    expect(await notifications(office.appUserId)).toEqual([]);
    expect(await notifications(viewer.appUserId)).toEqual([]);
  });

  it('writes the field_pack.issued event in the history with the actor and IP', async () => {
    const rows = await harnessSql()<
      {
        actor_app_user_id: string;
        object_type: string;
        object_id: string;
        details: Record<string, unknown>;
        ip: string;
      }[]
    >`select actor_app_user_id, object_type, object_id, details, host(ip) as ip from public.event_log
      where tenant_id = ${tA}::uuid and action = 'field_pack.issued' and object_id = ${pA}::uuid`;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.actor_app_user_id).toBe(office.appUserId);
    expect(rows[0]!.object_type).toBe('project');
    expect(rows[0]!.ip).toBe('203.0.113.7');
    expect(rows[0]!.details).toMatchObject({ model_version_id: vNew, tasks: 2, notified: 2 });
  });

  it('emails the crew in their own language with the field pack link', async () => {
    clearStubOutbox();
    await runJobs({ onlyTenantId: tA });
    const en = readStubOutbox().filter((m) => m.to === crew.email);
    const es = readStubOutbox().filter((m) => m.to === crewEs.email);
    expect(en).toHaveLength(1);
    expect(en[0]!.subject).toBe('New field pack issued');
    expect(en[0]!.text).toContain('Kitchen remodel');
    expect(en[0]!.text).toContain(`http://localhost:3000/projects/${pA}/field`);
    expect(es).toHaveLength(1);
    expect(es[0]!.subject).toBe('Nuevo paquete de obra emitido');
    expect(es[0]!.text).toContain(`http://localhost:3000/projects/${pA}/field`);
    expect(readStubOutbox().filter((m) => m.to === unassigned.email)).toEqual([]);
  });

  it('a second issue writes a newer pack the phone opens', async () => {
    const r = await issueFieldPack(sOffice.serverDb as never, pA, null);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect((await readFieldPack(sCrew.serverDb as never, pA))?.pack?.issueId).toBe(r.value.issueId);
    expect(await notifications(crew.appUserId)).toHaveLength(2);
    expect(vOld).not.toBe(vNew);
  });

  it('a sent version is enough without a published task', async () => {
    const r = await issueFieldPack(sOffice.serverDb as never, pSent, null);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.notified).toBe(1);
    const [row] = await harnessSql()<{ task_ids: string[] }[]>`
      select task_ids from public.field_pack_issue where id = ${r.value.issueId}::uuid`;
    expect(row!.task_ids).toEqual([]);
  });

  it('a project with no version yet gets a checkpoint of its model for the pack', async () => {
    const [pNew] = await createProjects(tA, 1);
    const { error } = await adminDb().from('field_task').insert({
      tenant_id: tA,
      project_id: pNew!,
      room_id: ROOM,
      room: 'Kitchen',
      phase: 'Demo',
      phase_position: 0,
      position: 0,
      text_en: 'Remove the base cabinets',
      status: 'published',
    });
    expect(error).toBeNull();
    const r = await issueFieldPack(sOffice.serverDb as never, pNew!, null);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const versions = await harnessSql()<{ id: string; created_by: string }[]>`
      select id, created_by from public.model_version where project_id = ${pNew!}::uuid`;
    expect(versions).toHaveLength(1);
    expect(versions[0]!.id).toBe(r.value.modelVersionId);
    expect(versions[0]!.created_by).toBe(office.appUserId);
  });

  it('refuses with nothing_to_issue when there is no published task and no sent version', async () => {
    expect(await issueFieldPack(sOffice.serverDb as never, pEmpty, null)).toEqual({
      ok: false,
      code: 'nothing_to_issue',
    });
    const rows =
      await harnessSql()`select id from public.field_pack_issue where project_id = ${pEmpty}::uuid`;
    expect(rows).toHaveLength(0);
  });

  it('refuses without Edit field tasks', async () => {
    expect(await issueFieldPack(sViewer.serverDb as never, pA, null)).toEqual({
      ok: false,
      code: 'permission_denied',
    });
  });

  it('another company cannot issue the pack, read it or be notified (rule 4)', async () => {
    const before =
      await harnessSql()`select id from public.field_pack_issue where project_id = ${pA}::uuid`;
    expect(await issueFieldPack(sB.serverDb as never, pA, null)).toEqual({
      ok: false,
      code: 'project_not_found',
    });
    const after =
      await harnessSql()`select id from public.field_pack_issue where project_id = ${pA}::uuid`;
    expect(after).toHaveLength(before.length);
    expect(await readFieldPack(sB.serverDb as never, pA)).toBeNull();
    // And company A cannot issue company B's.
    expect(await issueFieldPack(sOffice.serverDb as never, pB, null)).toEqual({
      ok: false,
      code: 'project_not_found',
    });
    // A member cannot write a field_pack_issue row directly.
    const direct = await sOffice.serverDb.from('field_pack_issue').insert({
      tenant_id: tA,
      project_id: pA,
      model_version_id: vNew,
    });
    expect(direct.error).not.toBeNull();
  });
});
