-- EZD-1411 (S17 Controls "Save PDF: Downloads the field pack PDF (in the user's language) to the phone. Works offline
-- from the cached pack"; Permissions "Save PDF: View projects (scoped to assigned projects)"; Events
-- field_pack.pdf_saved (new); 08 Exports "Field pack | PDF + offline cache | Per-room pages, tasks, in user's language |
-- View projects"; vault/build/assumptions/EZD-1411.md Settled "Responsibility box", "Pages and size", "Offline Save
-- PDF").
--
-- 1. field_pack_issue.pdf_job_id: the export job that writes the issue's PDFs. A before-insert trigger queues it with
--    every issue (Issue field pack, EZD-1421, inserts the row): payload { fieldPack: { issueId, languages } }, English
--    always and Spanish when an active member of the company who can see the project reads Spanish. The job
--    (server/jobs/handlers/field-pack-pdf.ts) writes <tenant>/<project>/<job>/field-pack-<language>.pdf in the exports
--    bucket. Members still cannot write field_pack_issue (no insert, update or delete policy).
-- 2. storage_exports_field_pack_select: a member reads an issue's PDFs when the folder is their company's, names an
--    issue's job in a project they can see, and they hold View projects (S17 Decision 6: Save PDF needs only View
--    projects). Crew are Listed members, so the scope check is what keeps one crew off another project's pack.
-- 3. A new field action kind pdf_saved (Save PDF, queued offline like the other field actions), needing View projects.
--    The field-actions route emits field_pack.pdf_saved when it is recorded. Nothing is applied to any table.

alter table public.field_pack_issue add column pdf_job_id uuid references public.job (id) on delete set null;
create index field_pack_issue_pdf_job_idx on public.field_pack_issue (pdf_job_id) where pdf_job_id is not null;

create function private.queue_field_pack_pdf()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_languages jsonb := '["en"]'::jsonb;
begin
  if exists (
      select 1 from public.membership m
      join public.app_user u on u.id = m.user_id
      where m.tenant_id = new.tenant_id and m.status = 'active' and u.language = 'es'
        and (m.scope = 'all' or exists (
          select 1 from public.membership_project mp
          where mp.membership_id = m.id and mp.project_id = new.project_id))) then
    v_languages := '["en", "es"]'::jsonb;
  end if;
  insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, run_after, created_by)
  values (new.tenant_id, new.project_id, 'export',
    jsonb_build_object('fieldPack', jsonb_build_object('issueId', new.id, 'languages', v_languages)),
    'queued', 3, now(), new.issued_by)
  returning id into new.pdf_job_id;
  return new;
end
$$;
revoke all on function private.queue_field_pack_pdf() from public;

create trigger field_pack_issue_queue_pdf
  before insert on public.field_pack_issue
  for each row execute function private.queue_field_pack_pdf();

create policy storage_exports_field_pack_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'exports'
    and (storage.foldername(name))[1] = (select private.tenant_id())::text
    and exists (
      select 1 from public.field_pack_issue i
      where i.pdf_job_id is not null
        and i.tenant_id::text = (storage.foldername(name))[1]
        and i.project_id::text = (storage.foldername(name))[2]
        and i.pdf_job_id::text = (storage.foldername(name))[3]
        and private.can_see_project(i.project_id))
    and exists (
      select 1 from public.user_permission up
      where up.membership_id = nullif(auth.jwt() ->> 'membership_id', '')::uuid
        and up.tenant_id = (select private.tenant_id())
        and up.permission_key = 'view_projects'
        and up.granted)
  );

-- The new kind.
alter table public.offline_change
  drop constraint offline_change_kind_check,
  add constraint offline_change_kind_check check (
    kind in ('measurement', 'task_check', 'photo_pin', 'field_measure_send', 'task_photo', 'pdf_saved'));

-- As 20261126120000, with pdf_saved needing View projects.
create or replace function private.field_action_permission(p_kind text)
returns text language sql immutable set search_path = '' as $$
  select case p_kind
    when 'task_check' then 'check_off_tasks'
    when 'photo_pin' then 'photo_notes'
    when 'task_photo' then 'photo_notes'
    when 'measurement' then 'send_field_measurement'
    when 'field_measure_send' then 'send_field_measurement'
    when 'pdf_saved' then 'view_projects'
  end;
$$;
revoke all on function private.field_action_permission(text) from public;
