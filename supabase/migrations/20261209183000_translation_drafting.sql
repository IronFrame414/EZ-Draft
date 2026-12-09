-- EZD-1502 AI drafting (W14; S16 Entry points; 02 Stack AI; Q-0234 no review queue; Q-0792 measurement check;
-- vault/build/assumptions/EZD-1502.md Settled rows "Which texts are drafted", "How the job calls the AI", "Where the
-- Spanish goes", "Failed drafting", "Measurement check").
--
-- 1. job.kind gains translation_draft (the newest job_kind_check is 20261209010000_render_model_change.sql). Its payload
--    is { ids: [translation ids] } (at most 200); the job is company-level (no project) and is only ever queued by the
--    definer functions below, so it carries no created_by (the handler refuses one that does).
-- 2. translation.number_mismatch: true when the AI's Spanish changed a number, unit or code (Q-0792); text_es stays
--    null and the crew see the English. Null until a draft is checked.
-- 3. private.queue_translation_phrase(tenant, text): stores the phrase (EZD-1501) and answers its Spanish when the
--    company already has it (a cache hit: no job, no AI call). Otherwise it adds the phrase to the company's queued
--    translation_draft job (one job collects up to 200 phrases), or queues a new one. A phrase whose last draft failed
--    the measurement check is not queued again; a changed English text is a new phrase and is drafted.
-- 4. A before-update trigger on field_task, for a member's write only: publishing a draft, or changing a published or done task's English
--    (office edit, or a phone edit by an English user), sets text_es to null in the same write, then fills it from
--    the store or queues drafting. Inserts are not drafted (rows are inserted as drafts; publish drafts them).
-- 5. After-triggers on library_item and field_pack_issue: a saved note (EZD-714), and at Issue field pack (EZD-1421)
--    the keynotes typed on the issued version's sheets (EZD-704) and details (EZD-805) plus the issue's tasks still
--    without Spanish. No member-callable function is added.
-- 6. public.save_translation_draft(tenant, id, text_es) for the job (secret key only): stores the Spanish (or, with a
--    null text, marks the phrase number_mismatch), fills every published or done field_task of the company whose
--    normalised English matches and whose text_es is null, and queues the Spanish field pack PDF of the newest issue
--    again when it carries a filled task and an assigned member reads Spanish (EZD-1411), and writes translation.created
--    to the event log (the job has no session for the event sink). No notification (Q-0234).
-- No new table and no member policy: translation keeps RLS with only the API gate policy (EZD-1501).

-- 1. The job kind.
alter table public.job
  drop constraint job_kind_check,
  add constraint job_kind_check check (
    kind in ('import', 'export', 'render', 'ai_read', 'thumbnail', 'diff', 'cleanup', 'test', 'notification_email',
      'project_purge', 'field_task_draft', 'reference_convert', 'client_sheet_images', 'billing_seat_sync',
      'takeoff_snapshot', 'site_photo_display', 'render_check', 'translation_draft')
  );

-- 2. The measurement check's mark.
alter table public.translation add column number_mismatch boolean;

-- 3. Store a phrase and answer its Spanish, or queue it.
create function private.queue_translation_phrase(p_tenant uuid, p_text text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_es text;
  v_mismatch boolean;
  v_job uuid;
begin
  if p_text is null or btrim(regexp_replace(p_text, '[ \t\n\r\f\v]+', ' ', 'g'), ' ') = '' then
    return null;
  end if;
  v_id := private.store_translation_phrase(p_tenant, p_text);
  select t.text_es, t.number_mismatch into v_es, v_mismatch from public.translation t where t.id = v_id;
  if v_es is not null then
    return v_es;
  end if;
  if coalesce(v_mismatch, false) then
    return null;
  end if;
  if exists (
      select 1 from public.job j
      where j.tenant_id = p_tenant and j.kind = 'translation_draft' and j.status in ('queued', 'running')
        and j.payload -> 'ids' ? v_id::text) then
    return null;
  end if;
  select j.id into v_job from public.job j
  where j.tenant_id = p_tenant and j.kind = 'translation_draft' and j.status = 'queued' and j.attempts = 0
    and jsonb_array_length(j.payload -> 'ids') < 200
  order by j.created_at
  limit 1
  for update skip locked;
  if v_job is not null then
    update public.job j set payload = jsonb_set(j.payload, '{ids}', (j.payload -> 'ids') || to_jsonb(v_id::text))
    where j.id = v_job;
  else
    insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, run_after)
    values (p_tenant, null, 'translation_draft', jsonb_build_object('ids', jsonb_build_array(v_id::text)), 'queued',
      5, now());
  end if;
  return null;
end
$$;
revoke all on function private.queue_translation_phrase(uuid, text) from public, anon, authenticated, service_role;

-- 4. Publishing or changing the English of a crew-visible task drafts its Spanish.
create function private.field_task_translation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Only a member's write (publish, office edit, phone edit) drafts; seeds and server-side writes do not.
  if nullif(auth.jwt() ->> 'app_user_id', '') is null or new.status not in ('published', 'done') then
    return new;
  end if;
  if new.text_en is distinct from old.text_en then
    new.text_es := null;
  elsif old.status <> 'draft' then
    return new;
  end if;
  if new.text_es is null then
    new.text_es := private.queue_translation_phrase(new.tenant_id, new.text_en);
  end if;
  return new;
end
$$;
revoke all on function private.field_task_translation() from public;

create trigger field_task_translation
  before update of status, text_en on public.field_task
  for each row execute function private.field_task_translation();

-- 5. A saved note (EZD-714) and an issued field pack (EZD-1421) queue their texts, by trigger (no member-callable
--    function). A note queues when a member adds it or changes its text. An issue queues the keynotes of the issued
--    version (sheet_set annotations of kind keynote, EZD-704; detail keynotes, EZD-805), and its tasks with no Spanish
--    whose phrase is already in the store (published through the app; a failed draft is queued again, a drafted one
--    fills the task at once).
create function private.library_note_translation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Only a note a member saved: the starting notes seeded for a company are not drafted.
  if new.kind = 'note' and nullif(auth.jwt() ->> 'app_user_id', '') is not null
      and (tg_op = 'INSERT' or new.name is distinct from old.name) then
    perform private.queue_translation_phrase(new.tenant_id, left(new.name, 4000));
  end if;
  return null;
end
$$;
revoke all on function private.library_note_translation() from public;

create trigger library_item_note_translation
  after insert or update of name on public.library_item
  for each row execute function private.library_note_translation();

create function private.field_pack_issue_translation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_text text;
  v_es text;
  r record;
begin
  for v_text in
    select distinct k.text from (
      select a ->> 'text' as text
      from public.model_version v,
        jsonb_array_elements(coalesce(v.model_json -> 'objects', '[]'::jsonb)) o,
        jsonb_array_elements(case when jsonb_typeof(o -> 'data' -> 'annotations') = 'array'
          then o -> 'data' -> 'annotations' else '[]'::jsonb end) a
      where v.id = new.model_version_id and v.tenant_id = new.tenant_id
        and o ->> 'type' = 'sheet_set' and a ->> 'kind' = 'keynote'
      union all
      select k ->> 'text'
      from public.model_version v,
        jsonb_array_elements(coalesce(v.model_json -> 'objects', '[]'::jsonb)) o,
        jsonb_array_elements(case when jsonb_typeof(o -> 'data' -> 'keynotes') = 'array'
          then o -> 'data' -> 'keynotes' else '[]'::jsonb end) k
      where v.id = new.model_version_id and v.tenant_id = new.tenant_id and o ->> 'type' = 'detail'
    ) k
    where k.text is not null and btrim(k.text) <> ''
    limit 2000
  loop
    perform private.queue_translation_phrase(new.tenant_id, left(v_text, 4000));
  end loop;
  for r in
    select t.id, t.text_en from public.field_task t
    where t.tenant_id = new.tenant_id and t.id = any (new.task_ids) and t.text_es is null
      and t.status in ('published', 'done')
      and exists (
        select 1 from public.translation tr
        where tr.tenant_id = new.tenant_id
          and tr.phrase_en = btrim(regexp_replace(t.text_en, '[ \t\n\r\f\v]+', ' ', 'g'), ' '))
  loop
    v_es := private.queue_translation_phrase(new.tenant_id, r.text_en);
    if v_es is not null then
      update public.field_task t set text_es = v_es where t.id = r.id and t.text_es is null;
    end if;
  end loop;
  return null;
end
$$;
revoke all on function private.field_pack_issue_translation() from public;

create trigger field_pack_issue_translation
  after insert on public.field_pack_issue
  for each row execute function private.field_pack_issue_translation();

-- 6. The job's save. p_text_es null: the draft failed the measurement check. Answers { stored, tasks, pdfJobs }.
create function public.save_translation_draft(p_tenant uuid, p_id uuid, p_text_es text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_phrase text;
  v_es text;
  v_tasks uuid[];
  v_jobs uuid[];
begin
  select t.phrase_en, t.text_es into v_phrase, v_es from public.translation t
  where t.id = p_id and t.tenant_id = p_tenant
  for update;
  if not found then
    return jsonb_build_object('stored', false, 'tasks', 0, 'pdfJobs', 0);
  end if;
  if v_es is not null then
    -- Drafted already (a rerun): nothing changes.
    return jsonb_build_object('stored', false, 'tasks', 0, 'pdfJobs', 0);
  end if;
  if p_text_es is null or btrim(p_text_es) = '' then
    update public.translation t set drafted_at = now(), number_mismatch = true where t.id = p_id;
    return jsonb_build_object('stored', false, 'tasks', 0, 'pdfJobs', 0);
  end if;
  if length(p_text_es) > 2000 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  update public.translation t set text_es = p_text_es, drafted_at = now(), number_mismatch = false
  where t.id = p_id;

  with filled as (
    update public.field_task t set text_es = p_text_es
    where t.tenant_id = p_tenant and t.text_es is null and t.status in ('published', 'done')
      and btrim(regexp_replace(t.text_en, '[ \t\n\r\f\v]+', ' ', 'g'), ' ') = v_phrase
    returning t.id
  )
  select coalesce(array_agg(id), '{}') into v_tasks from filled;

  -- The newest issue of each project that carries a filled task gets its PDFs again, Spanish included, when an
  -- active member who can see the project reads Spanish (the same rule as private.queue_field_pack_pdf). A job
  -- still queued or running is left as it is: it reads the tasks when it runs.
  if cardinality(v_tasks) > 0 then
    with newest as (
      select distinct on (i.project_id) i.id, i.project_id, i.task_ids, i.pdf_job_id
      from public.field_pack_issue i
      where i.tenant_id = p_tenant
        and i.project_id in (select t.project_id from public.field_task t where t.id = any (v_tasks))
      order by i.project_id, i.issued_at desc, i.id desc
    ),
    requeued as (
      update public.job j
        set status = 'queued', attempts = 0, run_after = now(), error = null, result = null, state = null,
            progress = 0, started_at = null, finished_at = null, run_id = null, lease_expires_at = null,
            payload = jsonb_set(j.payload, '{fieldPack,languages}', '["en", "es"]'::jsonb)
      from newest n
      where j.id = n.pdf_job_id and j.tenant_id = p_tenant and j.status in ('done', 'failed')
        and n.task_ids && v_tasks
        and exists (
          select 1 from public.membership m
          join public.app_user u on u.id = m.user_id
          where m.tenant_id = p_tenant and m.status = 'active' and u.language = 'es'
            and (m.scope = 'all' or exists (
              select 1 from public.membership_project mp
              where mp.membership_id = m.id and mp.project_id = n.project_id)))
      returning j.id
    )
    select coalesce(array_agg(id), '{}') into v_jobs from requeued;
  else
    v_jobs := '{}';
  end if;

  -- translation.created (07; internal): written here, in the save's transaction, as the job has no session.
  perform private.write_event_log_as('translation.created', p_tenant, null, 'translation', p_id,
    jsonb_build_object('tasks', cardinality(v_tasks), 'pdf_jobs', cardinality(v_jobs)), null);
  return jsonb_build_object('stored', true, 'tasks', cardinality(v_tasks), 'pdfJobs', cardinality(v_jobs));
end
$$;
revoke all on function public.save_translation_draft(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.save_translation_draft(uuid, uuid, text) to service_role;
