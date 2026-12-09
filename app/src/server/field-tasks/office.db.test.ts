// EZD-1420 on the local stack (S22 Field tasks Controls "Add task / Delete / drag to reorder: Manual edits within a
// phase"; "Task text (EN)"; "Linked objects"; "Publish selected / Publish all: Marks drafts as published tasks";
// Permissions "Draft, edit, reorder, delete, publish tasks ...: Edit field tasks. No edit lock needed"; Validation "a
// task needs text"; Decisions 2; AC-EZD-1420-1 drafts stay hidden from crew until published; CLAUDE.md rule 4: one
// company cannot read or change another company's rows through the new functions). Expected values come from those
// rules: a task added to a phase holding positions 0 and 1 gets 2; a move to 0 renumbers the phase 0, 1, 2; Publish
// selected publishes only the named drafts, Publish all the rest; refusals 42501 (no Edit field tasks), P0002
// (project or task not there for the caller), 22023 (bad input).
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
  type Session,
} from '../../../test-harness/rls/fixtures';
import { readOfficeTasks } from './office';

const ROOM = '11111111-1111-4111-8111-111111111111';

type Row = {
  id: string;
  text_en: string;
  position: number;
  status: string;
  linked_objects: unknown;
};

// EZD-1502: a member's publish, English edit or saved note queues a translation_draft job, so this file holds the
// shared job-queue lock (test-harness/jobs/queue-lock.ts); the file-level afterAll runs after the company is removed.
let releaseJobQueue: () => Promise<void> = async () => {};
beforeAll(async () => {
  releaseJobQueue = await holdJobQueueShared();
}, 180000);
afterAll(async () => {
  await releaseJobQueue();
});

describe('EZD-1420 office field task writes', () => {
  let tA = '';
  let pA = '';
  let pOther = '';
  let sOffice: Session;
  let sCrew: Session;
  let sListed: Session;
  let sB: Session;
  let pB = '';
  let ids: Record<string, string> = {};

  const rows = async (projectId = pA) =>
    harnessSql()<Row[]>`
      select id, text_en, position, status, linked_objects from public.field_task
      where project_id = ${projectId}::uuid order by phase_position, position, id`;

  beforeAll(async () => {
    tA = await createTenant();
    [pA, pOther] = await createProjects(tA, 2);
    const office = await createMember({ tenantId: tA, scope: 'all' });
    const crew = await createMember({ tenantId: tA, scope: 'all' });
    const listed = await createMember({ tenantId: tA, scope: 'listed', listed: [pOther] });
    await setPermissions(tA, office.membershipId, ['view_projects', 'edit_field_tasks']);
    await setPermissions(tA, crew.membershipId, ['view_projects', 'check_off_tasks']);
    await setPermissions(tA, listed.membershipId, ['view_projects', 'edit_field_tasks']);
    sOffice = await signIn(office.email);
    sCrew = await signIn(crew.email);
    sListed = await signIn(listed.email);
    const tB = await createTenant();
    [pB] = await createProjects(tB, 1);
    const b = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tB, b.membershipId, ['view_projects', 'edit_field_tasks']);
    sB = await signIn(b.email);

    const seed = (
      text: string,
      phase: string,
      phasePosition: number,
      position: number,
      status: string,
    ) => ({
      tenant_id: tA,
      project_id: pA,
      room_id: ROOM,
      room: 'Kitchen',
      phase,
      phase_position: phasePosition,
      position,
      text_en: text,
      status,
    });
    const { data, error } = await adminDb()
      .from('field_task')
      .insert([
        seed('Remove the base cabinets', 'Demo', 0, 0, 'draft'),
        seed('Cap the sink supply lines', 'Demo', 0, 1, 'published'),
        seed('Run the dishwasher circuit', 'Rough-in', 1, 0, 'draft'),
        seed('Set the range outlet', 'Rough-in', 1, 1, 'draft'),
      ])
      .select('id, text_en');
    expect(error).toBeNull();
    ids = Object.fromEntries((data ?? []).map((r) => [r.text_en, r.id]));
  }, 180000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('Add task puts a draft at the end of the room phase', async () => {
    const { data, error } = await sOffice.serverDb.rpc('add_field_task', {
      p_project: pA,
      p_room_id: ROOM,
      p_room: 'Kitchen',
      p_phase: 'Demo',
      p_phase_position: 0,
      p_text: '  Pull the old range  ',
    });
    expect(error).toBeNull();
    const [row] = await harnessSql()<
      {
        text_en: string;
        position: number;
        status: string;
        job_id: string | null;
        tenant_id: string;
      }[]
    >`select text_en, position, status, job_id, tenant_id from public.field_task where id = ${data as string}::uuid`;
    expect(row).toEqual({
      text_en: 'Pull the old range',
      position: 2,
      status: 'draft',
      job_id: null,
      tenant_id: tA,
    });
    ids['Pull the old range'] = data as string;
    const empty = await sOffice.serverDb.rpc('add_field_task', {
      p_project: pA,
      p_room_id: ROOM,
      p_room: 'Kitchen',
      p_phase: 'Demo',
      p_phase_position: 0,
      p_text: '   ',
    });
    expect(empty.error?.code).toBe('22023');
  });

  it('edits the English text and the linked objects; a task needs text', async () => {
    const id = ids['Run the dishwasher circuit']!;
    const ok = await sOffice.serverDb.rpc('update_field_task', {
      p_project: pA,
      p_task: id,
      p_text: 'Run dedicated 20A GFCI circuit to dishwasher DW24.',
      p_links: ['w1', 'd2'],
    });
    expect(ok.error).toBeNull();
    // A null text leaves the text; a null list leaves the links.
    const linksOnly = await sOffice.serverDb.rpc('update_field_task', {
      p_project: pA,
      p_task: id,
      p_text: null as unknown as string,
      p_links: ['w1'],
    });
    expect(linksOnly.error).toBeNull();
    const row = (await rows()).find((r) => r.id === id)!;
    expect(row.text_en).toBe('Run dedicated 20A GFCI circuit to dishwasher DW24.');
    expect(row.linked_objects).toEqual(['w1']);
    const blank = await sOffice.serverDb.rpc('update_field_task', {
      p_project: pA,
      p_task: id,
      p_text: ' ',
      p_links: null as unknown as string[],
    });
    expect(blank.error?.code).toBe('22023');
    const badLinks = await sOffice.serverDb.rpc('update_field_task', {
      p_project: pA,
      p_task: id,
      p_text: null as unknown as string,
      p_links: [1, 2] as unknown as string[],
    });
    expect(badLinks.error?.code).toBe('22023');
  });

  it('a move renumbers the tasks of the phase in the new order', async () => {
    const moved = ids['Pull the old range']!;
    const { error } = await sOffice.serverDb.rpc('move_field_task', {
      p_project: pA,
      p_task: moved,
      p_position: 0,
    });
    expect(error).toBeNull();
    const demo = (await rows()).filter((r) =>
      [ids['Remove the base cabinets'], ids['Cap the sink supply lines'], moved].includes(r.id),
    );
    expect(demo.map((r) => [r.text_en, r.position])).toEqual([
      ['Pull the old range', 0],
      ['Remove the base cabinets', 1],
      ['Cap the sink supply lines', 2],
    ]);
  });

  it('drafts are hidden from a reader without Edit field tasks until published', async () => {
    const crewView = await readOfficeTasks(sCrew.serverDb, pA, false);
    expect(crewView!.tasks.map((t) => t.textEn)).toEqual(['Cap the sink supply lines']);
    const officeView = await readOfficeTasks(sOffice.serverDb, pA, true);
    expect(officeView!.tasks.filter((t) => t.status === 'draft')).toHaveLength(4);
    expect(officeView!.canEdit).toBe(true);
    expect(officeView!.lastIssue).toBeNull();
    // Another company's member does not see the project.
    expect(await readOfficeTasks(sB.serverDb, pA, true)).toBeNull();
  });

  it('Publish selected publishes the named drafts; Publish all the rest', async () => {
    const one = ids['Set the range outlet']!;
    const sel = await sOffice.serverDb.rpc('publish_field_tasks', { p_project: pA, p_ids: [one] });
    expect(sel.error).toBeNull();
    expect(sel.data).toBe(1);
    expect((await rows()).filter((r) => r.status === 'published').map((r) => r.id)).toContain(one);
    expect((await rows()).filter((r) => r.status === 'draft')).toHaveLength(3);
    const all = await sOffice.serverDb.rpc('publish_field_tasks', {
      p_project: pA,
      p_ids: null as unknown as string[],
    });
    expect(all.data).toBe(3);
    expect((await rows()).every((r) => r.status === 'published')).toBe(true);
    const crewView = await readOfficeTasks(sCrew.serverDb, pA, false);
    expect(crewView!.tasks).toHaveLength(5);
  });

  it('Delete removes the task', async () => {
    const id = ids['Pull the old range']!;
    const { error } = await sOffice.serverDb.rpc('delete_field_task', {
      p_project: pA,
      p_task: id,
    });
    expect(error).toBeNull();
    expect((await rows()).map((r) => r.id)).not.toContain(id);
    const again = await sOffice.serverDb.rpc('delete_field_task', { p_project: pA, p_task: id });
    expect(again.error?.code).toBe('P0002');
    expect(again.error?.message).toBe('task_not_found');
  });

  it('refuses a member without Edit field tasks, out of scope, or of another company, and changes nothing', async () => {
    const before = await rows();
    const id = ids['Remove the base cabinets']!;
    const calls = (s: Session) => [
      s.serverDb.rpc('add_field_task', {
        p_project: pA,
        p_room_id: ROOM,
        p_room: 'Kitchen',
        p_phase: 'Demo',
        p_phase_position: 0,
        p_text: 'Intruder',
      }),
      s.serverDb.rpc('update_field_task', {
        p_project: pA,
        p_task: id,
        p_text: 'Intruder',
        p_links: null as unknown as string[],
      }),
      s.serverDb.rpc('move_field_task', { p_project: pA, p_task: id, p_position: 3 }),
      s.serverDb.rpc('delete_field_task', { p_project: pA, p_task: id }),
      s.serverDb.rpc('publish_field_tasks', { p_project: pA, p_ids: null as unknown as string[] }),
    ];
    for (const r of await Promise.all(calls(sCrew))) expect(r.error?.code).toBe('42501');
    for (const r of await Promise.all(calls(sListed))) {
      expect(r.error?.code).toBe('P0002');
      expect(r.error?.message).toBe('project_not_found');
    }
    for (const r of await Promise.all(calls(sB))) {
      expect(r.error?.code).toBe('P0002');
      expect(r.error?.message).toBe('project_not_found');
    }
    // Company B on its own project naming company A's task: no such task there.
    for (const r of await Promise.all([
      sB.serverDb.rpc('update_field_task', {
        p_project: pB,
        p_task: id,
        p_text: 'Intruder',
        p_links: null as unknown as string[],
      }),
      sB.serverDb.rpc('move_field_task', { p_project: pB, p_task: id, p_position: 3 }),
      sB.serverDb.rpc('delete_field_task', { p_project: pB, p_task: id }),
    ])) {
      expect(r.error?.code).toBe('P0002');
      expect(r.error?.message).toBe('task_not_found');
    }
    const pubB = await sB.serverDb.rpc('publish_field_tasks', { p_project: pB, p_ids: [id] });
    expect(pubB.data).toBe(0);
    expect(await rows()).toEqual(before);
    // The helper is not callable by members.
    const helper = await sOffice.serverDb.rpc('field_task_office_check', { p_project: pA });
    expect(helper.error).not.toBeNull();
  });
});
