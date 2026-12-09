// EZD-1502 AI drafting on the local stack. Expected values: AC-EZD-1502-1 (publishing fills the Spanish from the stub
// and stores the phrase once; the same text on a second job reuses it with no AI call and no notification),
// AC-EZD-1502-2 (Q-0792: a draft that changes 34 1/2" to 34" is not stored and the Spanish user sees the English; a
// draft that keeps every number is stored), and vault/build/assumptions/EZD-1502.md Settled rows: "Test numbers" (1
// provider call for the first publish, 0 for the same phrase on a second job; "  Install  GFCI " and "Install GFCI"
// are 1 row, "install gfci" a second row), "Which texts are drafted" (publish, English edits, notes, keynotes at
// issue), "Where the Spanish goes" (tasks with no Spanish; the Spanish field pack PDF built again), "Review pill
// source" (no review item), "Issue field pack while Spanish is not ready". The Spanish text is the recording's fixed
// text (translation-draft-recording.ts). Holds the shared job-queue lock; every runJobs call passes this file's tenant.
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { expectSafeToRunTwice } from '../../../test-harness/jobs/run-twice';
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
import { taskText } from '../../field-pack/tasks-rows';
import { clearStubRecordings, lastStubRequests, setStubRecording } from '../ai/test-harness/stub';
import { readOfficeTasks, publishFieldTasks, updateFieldTask } from '../field-tasks/office';
import { createJobsDbClient } from '../jobs/db';
import { createJobQueue } from '../jobs/queue';
import { runJobs } from '../jobs/runner';
import { TRANSLATION_DRAFT_PURPOSE } from '../jobs/handlers/translation-draft-purpose';
import {
  TRANSLATION_STUB_ES,
  translationDraftRecording,
} from '../jobs/handlers/translation-draft-recording';

type TranslationRow = {
  phrase_en: string;
  text_es: string | null;
  drafted_at: string | null;
  number_mismatch: boolean | null;
};

describe('EZD-1502 AI drafting', () => {
  let tenantA = '';
  let tenantB = '';
  let p1 = '';
  let p2 = '';
  let pB = '';
  let office: Session;
  let officeB: Session;
  let spanishCrew: Session;
  let queue: ReturnType<typeof createJobQueue>;
  let release: () => Promise<void>;

  const addDraft = async (projectId: string, text: string, tenant = tenantA) => {
    const [row] = await harnessSql()<{ id: string }[]>`
      insert into public.field_task (tenant_id, project_id, room, phase, phase_position, position, text_en, status)
      values (${tenant}::uuid, ${projectId}::uuid, 'Kitchen', 'Rough-in', 1, 0, ${text}, 'draft')
      returning id`;
    return row!.id;
  };

  const publish = async (projectId: string, ids: string[]) => {
    const r = await publishFieldTasks(office.serverDb as never, projectId, ids);
    expect(r).toEqual({ ok: true, value: ids.length });
  };

  const task = async (id: string) => {
    const [row] = await harnessSql()<{ text_en: string; text_es: string | null; status: string }[]>`
      select text_en, text_es, status from public.field_task where id = ${id}::uuid`;
    return row!;
  };

  const translations = async (tenant = tenantA): Promise<TranslationRow[]> =>
    harnessSql()<TranslationRow[]>`
      select phrase_en, text_es, drafted_at::text, number_mismatch from public.translation
      where tenant_id = ${tenant}::uuid order by phrase_en collate "C"`;

  const draftJobs = async (tenant = tenantA) =>
    harnessSql()<{ id: string; status: string; payload: { ids: string[] }; created_by: string | null }[]>`
      select id, status, payload, created_by from public.job
      where tenant_id = ${tenant}::uuid and kind = 'translation_draft' order by created_at`;

  const run = () => runJobs({ queue, onlyTenantId: tenantA });

  beforeAll(async () => {
    release = await holdJobQueueShared();
    queue = createJobQueue(createJobsDbClient());
    tenantA = await createTenant();
    tenantB = await createTenant();
    [p1, p2] = await createProjects(tenantA, 2);
    [pB] = await createProjects(tenantB, 1);
    const o = await createMember({ tenantId: tenantA, scope: 'all' });
    await setPermissions(tenantA, o.membershipId, ['view_projects', 'edit_field_tasks', 'settings_libraries']);
    office = await signIn(o.email);
    const crew = await createMember({ tenantId: tenantA, scope: 'all' });
    await setPermissions(tenantA, crew.membershipId, ['view_projects', 'check_off_tasks']);
    await harnessSql()`update public.app_user set language = 'es' where id = ${crew.appUserId}::uuid`;
    spanishCrew = await signIn(crew.email);
    const ob = await createMember({ tenantId: tenantB, scope: 'all' });
    await setPermissions(tenantB, ob.membershipId, ['view_projects', 'edit_field_tasks', 'settings_libraries']);
    officeB = await signIn(ob.email);
  }, 180000);

  beforeEach(() => clearStubRecordings());

  afterEach(async () => {
    await harnessSql()`delete from public.field_pack_issue where tenant_id in (${tenantA}::uuid, ${tenantB}::uuid)`;
    await harnessSql()`delete from public.field_task where tenant_id in (${tenantA}::uuid, ${tenantB}::uuid)`;
    await harnessSql()`delete from public.job where tenant_id in (${tenantA}::uuid, ${tenantB}::uuid)`;
    await harnessSql()`delete from public.translation where tenant_id in (${tenantA}::uuid, ${tenantB}::uuid)`;
  });

  afterAll(async () => {
    await harnessSql()`delete from public.job where tenant_id in (${tenantA}::uuid, ${tenantB}::uuid)`;
    await cleanup();
    await closeHarness();
    await release?.();
  });

  it('AC-EZD-1502-1 publishing fills the Spanish from the AI and stores the phrase once; the same text on a second job reuses it with no AI call and no notification @smoke', async () => {
    const notificationsBefore = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.notification where tenant_id = ${tenantA}::uuid`;

    const first = await addDraft(p1, '  Install  GFCI ');
    await publish(p1, [first]);
    // The publish write cleared nothing and queued one job for the phrase; the AI has not run yet.
    expect((await task(first)).text_es).toBeNull();
    expect((await draftJobs()).map((j) => [j.status, j.payload.ids.length, j.created_by])).toEqual([
      ['queued', 1, null],
    ]);

    await run();
    expect(lastStubRequests('anthropic')).toHaveLength(1);
    expect((await task(first)).text_es).toBe(TRANSLATION_STUB_ES[0]);
    const stored = await translations();
    expect(stored.map((r) => [r.phrase_en, r.text_es, r.number_mismatch])).toEqual([
      ['Install GFCI', TRANSLATION_STUB_ES[0], false],
    ]);
    expect(stored[0]!.drafted_at).not.toBeNull();
    const events = await harnessSql()<{ object_type: string }[]>`
      select object_type from public.event_log
      where tenant_id = ${tenantA}::uuid and action = 'translation.created'`;
    expect(events).toEqual([{ object_type: 'translation' }]);

    // The same phrase on a second job: filled in the publish write, no job, no AI call.
    clearStubRecordings();
    const second = await addDraft(p2, 'Install GFCI');
    await publish(p2, [second]);
    expect((await task(second)).text_es).toBe(TRANSLATION_STUB_ES[0]);
    expect((await draftJobs()).map((j) => j.status)).toEqual(['done']);
    await run();
    expect(lastStubRequests('anthropic')).toHaveLength(0);
    expect(await translations()).toHaveLength(1);

    // A different case is a different phrase: a second row, drafted on its own.
    const third = await addDraft(p2, 'install gfci');
    await publish(p2, [third]);
    expect((await translations()).map((r) => r.phrase_en)).toEqual(['Install GFCI', 'install gfci']);
    expect((await task(third)).text_es).toBeNull();
    expect((await draftJobs()).map((j) => j.status)).toEqual(['done', 'queued']);

    // No notification and no review item: Q-0234 removed the review queue.
    const notificationsAfter = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.notification where tenant_id = ${tenantA}::uuid`;
    expect(notificationsAfter[0]!.n).toBe(notificationsBefore[0]!.n);
    const reviews = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.review_item where tenant_id = ${tenantA}::uuid`;
    expect(reviews[0]!.n).toBe(0);
  });

  it('AC-EZD-1502-2 a draft that changes 34 1/2" to 34" is not stored and the Spanish user sees the English; a draft that keeps every number is stored', async () => {
    setStubRecording(
      'anthropic',
      TRANSLATION_DRAFT_PURPOSE,
      translationDraftRecording(['Coloque la cubierta del lavabo a 34" AFF']),
    );
    const changed = await addDraft(p1, 'Set the vanity top at 34 1/2" AFF');
    await publish(p1, [changed]);
    await run();
    expect(lastStubRequests('anthropic')).toHaveLength(1);
    expect((await task(changed)).text_es).toBeNull();
    const [row] = await translations();
    expect([row!.phrase_en, row!.text_es, row!.number_mismatch]).toEqual([
      'Set the vanity top at 34 1/2" AFF',
      null,
      true,
    ]);
    expect(row!.drafted_at).not.toBeNull();
    // The Spanish user's read of the task: no Spanish, so the English shows.
    const { data, error } = await spanishCrew.serverDb
      .from('field_task')
      .select('text_en, text_es')
      .eq('id', changed)
      .single();
    expect(error).toBeNull();
    const seen = data as { text_en: string; text_es: string | null };
    expect(taskText({ textEn: seen.text_en, textEs: seen.text_es }, 'es')).toBe(
      'Set the vanity top at 34 1/2" AFF',
    );

    setStubRecording(
      'anthropic',
      TRANSLATION_DRAFT_PURPOSE,
      translationDraftRecording(['Coloque la cubierta del lavabo a 34 1/2" AFF']),
    );
    const kept = await addDraft(p1, 'Set the vanity top at 34 1/2" AFF, centered');
    await publish(p1, [kept]);
    await run();
    expect((await task(kept)).text_es).toBe('Coloque la cubierta del lavabo a 34 1/2" AFF');
  });

  it('changing a published task\'s English clears its Spanish and drafts the new text; a Spanish edit drafts nothing', async () => {
    const id = await addDraft(p1, 'Install GFCI');
    await publish(p1, [id]);
    await run();
    expect((await task(id)).text_es).toBe(TRANSLATION_STUB_ES[0]);

    const r = await updateFieldTask(office.serverDb as never, p1, id, { text: 'Install a GFCI' });
    expect(r.ok).toBe(true);
    expect(await task(id)).toMatchObject({ text_en: 'Install a GFCI', text_es: null });
    expect((await draftJobs()).map((j) => j.status)).toEqual(['done', 'queued']);

    // A Spanish user's phone edit changes only the Spanish (EZD-1503) and queues nothing.
    await harnessSql()`delete from public.job where tenant_id = ${tenantA}::uuid and status = 'queued'`;
    await harnessSql()`update public.field_task set text_es = 'Instale un GFCI' where id = ${id}::uuid`;
    expect(await draftJobs()).toHaveLength(1);
  });

  it('a filled task of the newest issue builds the Spanish field pack PDF again', async () => {
    const id = await addDraft(p1, 'Install GFCI');
    await publish(p1, [id]);
    const [version] = await harnessSql()<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${p1}::uuid, ${tenantA}::uuid, '{"objects": []}'::jsonb, 1) returning id`;
    const [issue] = await harnessSql()<{ id: string; pdf_job_id: string }[]>`
      insert into public.field_pack_issue (tenant_id, project_id, model_version_id, task_ids)
      values (${tenantA}::uuid, ${p1}::uuid, ${version!.id}::uuid, ${[id]}::uuid[]) returning id, pdf_job_id`;
    await harnessSql()`update public.job set status = 'done', finished_at = now() where id = ${issue!.pdf_job_id}::uuid`;
    const [phrase] = await harnessSql()<{ id: string }[]>`
      select id from public.translation where tenant_id = ${tenantA}::uuid`;

    const { data, error } = await createJobsDbClient().rpc('save_translation_draft', {
      p_tenant: tenantA,
      p_id: phrase!.id,
      p_text_es: 'Instale el GFCI',
    });
    expect(error).toBeNull();
    expect(data).toEqual({ stored: true, tasks: 1, pdfJobs: 1 });
    const [pdf] = await harnessSql()<{ status: string; payload: { fieldPack: { languages: string[] } } }[]>`
      select status, payload from public.job where id = ${issue!.pdf_job_id}::uuid`;
    expect(pdf!.status).toBe('queued');
    expect(pdf!.payload.fieldPack.languages).toEqual(['en', 'es']);

    // A rerun of the save changes nothing.
    const again = await createJobsDbClient().rpc('save_translation_draft', {
      p_tenant: tenantA,
      p_id: phrase!.id,
      p_text_es: 'Otra cosa',
    });
    expect(again.data).toEqual({ stored: false, tasks: 0, pdfJobs: 0 });
  });

  it('Issue field pack queues the keynotes of the issued version and the tasks still without Spanish', async () => {
    const id = await addDraft(p1, 'Install GFCI');
    await publish(p1, [id]);
    await harnessSql()`delete from public.job where tenant_id = ${tenantA}::uuid`;
    const model = {
      objects: [
        {
          id: randomUUID(),
          type: 'sheet_set',
          schema_version: 1,
          data: {
            annotations: [
              { id: randomUUID(), sheet: 'A1', kind: 'keynote', at: { x: 0, y: 0 }, number: 1, text: 'Blocking at 36" AFF' },
              { id: randomUUID(), sheet: 'A1', kind: 'text', at: { x: 0, y: 0 }, text: 'Not a keynote' },
            ],
          },
        },
        {
          id: randomUUID(),
          type: 'detail',
          schema_version: 1,
          data: { keynotes: [{ id: randomUUID(), number: 1, text: '1/2" cement board', bubble: null }] },
        },
      ],
    };
    const [version] = await harnessSql()<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${p1}::uuid, ${tenantA}::uuid, ${JSON.stringify(model)}::text::jsonb, 1) returning id`;
    const [issue] = await harnessSql()<{ id: string }[]>`
      insert into public.field_pack_issue (tenant_id, project_id, model_version_id, task_ids)
      values (${tenantA}::uuid, ${p1}::uuid, ${version!.id}::uuid, ${[id]}::uuid[]) returning id`;

    // The issue's trigger queued the keynotes and the task still without Spanish, in one job.
    expect((await translations()).map((r) => r.phrase_en)).toEqual([
      '1/2" cement board',
      'Blocking at 36" AFF',
      'Install GFCI',
    ]);
    const jobs = await draftJobs();
    expect(jobs.map((j) => [j.status, j.payload.ids.length])).toEqual([['queued', 3]]);
    expect(issue!.id).toBeTruthy();
  });

  it('an issue does not draft a task whose phrase never went through publish', async () => {
    const [row] = await harnessSql()<{ id: string }[]>`
      insert into public.field_task (tenant_id, project_id, room, phase, phase_position, position, text_en, status)
      values (${tenantA}::uuid, ${p1}::uuid, 'Kitchen', 'Demo', 0, 0, 'Seeded straight as published', 'published')
      returning id`;
    const [version] = await harnessSql()<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${p1}::uuid, ${tenantA}::uuid, '{"objects": []}'::jsonb, 1) returning id`;
    await harnessSql()`
      insert into public.field_pack_issue (tenant_id, project_id, model_version_id, task_ids)
      values (${tenantA}::uuid, ${p1}::uuid, ${version!.id}::uuid, ${[row!.id]}::uuid[])`;
    expect(await translations()).toHaveLength(0);
    expect(await draftJobs()).toHaveLength(0);
  });

  it('a note a member saves queues its Spanish when added and when its text changes; a seeded note does not', async () => {
    // A note written without a member's session (the starting notes of a company) is not drafted.
    await harnessSql()`
      insert into public.library_item (tenant_id, kind, name, data)
      values (${tenantA}::uuid, 'note', 'A seeded starting note', '{"group": "general", "projectTypes": []}'::jsonb)`;
    expect(await translations()).toHaveLength(0);
    expect(await draftJobs()).toHaveLength(0);

    const made = await office.serverDb
      .from('library_item')
      .insert({
        tenant_id: tenantA,
        kind: 'note',
        name: 'Provide GFCI protection per NEC 210.8',
        data: { group: 'code', projectTypes: [] },
      })
      .select('id')
      .single();
    expect(made.error).toBeNull();
    const noteId = (made.data as { id: string }).id;
    expect((await translations()).map((r) => r.phrase_en)).toEqual(['Provide GFCI protection per NEC 210.8']);
    expect(await draftJobs()).toHaveLength(1);
    expect(await translations(tenantB)).toHaveLength(0);

    // A change to the group alone queues nothing; a new text is a new phrase in the same queued job.
    const regroup = await office.serverDb
      .from('library_item')
      .update({ data: { group: 'general', projectTypes: [] } })
      .eq('id', noteId);
    expect(regroup.error).toBeNull();
    expect(await translations()).toHaveLength(1);
    const retext = await office.serverDb
      .from('library_item')
      .update({ name: 'Provide AFCI protection per NEC 210.12' })
      .eq('id', noteId);
    expect(retext.error).toBeNull();
    expect(await translations()).toHaveLength(2);
    expect((await draftJobs()).map((j) => j.payload.ids.length)).toEqual([2]);
    await harnessSql()`delete from public.library_item where tenant_id = ${tenantA}::uuid and kind = 'note'`;
  });

  it('the office list counts published tasks without Spanish while a Spanish member is assigned', async () => {
    const a = await addDraft(p1, 'Install GFCI');
    const b = await addDraft(p1, 'Set the vanity');
    await addDraft(p1, 'Still a draft');
    await publish(p1, [a, b]);
    const list = await readOfficeTasks(office.serverDb as never, p1, true);
    expect(list?.spanishPending).toBe(2);
    // Another company's office cannot read the project at all.
    expect(await readOfficeTasks(officeB.serverDb as never, p1, true)).toBeNull();
    // Company B has no Spanish member: nothing is pending there.
    const bTask = await addDraft(pB, 'Install GFCI', tenantB);
    await harnessSql()`update public.field_task set status = 'published' where id = ${bTask}::uuid`;
    const listB = await readOfficeTasks(officeB.serverDb as never, pB, true);
    expect(listB?.spanishPending).toBe(0);
  });

  it('a translation_draft job a member queued is refused before any AI call', async () => {
    const [phrase] = await harnessSql()<{ id: string }[]>`
      insert into public.translation (tenant_id, phrase_en) values (${tenantA}::uuid, 'Hang drywall') returning id`;
    const [creator] = await harnessSql()<{ id: string }[]>`select id from public.app_user limit 1`;
    const [job] = await harnessSql()<{ id: string }[]>`
      insert into public.job (tenant_id, kind, payload, status, max_attempts, run_after, created_by)
      values (${tenantA}::uuid, 'translation_draft', ${JSON.stringify({ ids: [phrase!.id] })}::text::jsonb,
        'queued', 5, now(), ${creator!.id}::uuid) returning id`;
    await run();
    const [row] = await harnessSql()<{ status: string; error: string | null }[]>`
      select status, error from public.job where id = ${job!.id}::uuid`;
    expect(row).toEqual({ status: 'failed', error: 'permission_denied' });
    expect(lastStubRequests('anthropic')).toHaveLength(0);
  });

  it('T19 translation_draft is safe to run twice', async () => {
    const [phrase] = await harnessSql()<{ id: string }[]>`
      insert into public.translation (tenant_id, phrase_en) values (${tenantA}::uuid, 'Install GFCI') returning id`;
    await expectSafeToRunTwice('translation_draft', {
      payload: { ids: [phrase!.id] },
      job: { tenant_id: tenantA, created_by: null },
    });
    const [row] = await translations();
    expect(row!.text_es).toBe(TRANSLATION_STUB_ES[0]);
  });
});
