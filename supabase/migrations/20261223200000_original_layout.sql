-- EZD-3038a (decision row 2, Josh 2026-12-19, spec/additions/2026-12-19-model-2-5d-audit.md "Decisions after the
-- audit"; AC-EZD-3038a-1, -2): the original layout's stored state, its freeze and its reopen.
--
-- 1. project.original_version_id (nullable, the model_version frozen as the project's Original layout) and
--    project.original_reopened (true while the set layout is reopened for correction). Members never write them
--    directly: a guard refuses a change (and an insert with them set) from the API roles, so they are written only
--    by the two definer functions below.
-- 2. public.set_original_layout(p_project): gate, claims, Edit model and project scope (private.version_edit_caller),
--    then the existing version freeze (private.make_checkpoint, the function the Send flow calls) writes one
--    checkpoint labelled "Original layout". It is kept as a named row (is_snapshot), so the daily cleanup never
--    deletes it and model_version_freeze refuses its delete: an earlier Original layout stays as history when a
--    later one replaces it as the project's original. Refused (P0001 original_layout_set) while a layout is set and
--    not reopened. Answers { versionId, reopened: false }.
-- 3. public.reopen_original_layout(p_project): the same checks; the pointer stays and original_reopened becomes
--    true. Refused (P0001 original_layout_not_set) when none is set or it is already reopened. Answers
--    { versionId, reopened: true }.
-- Cause 'snapshot' on the row (no new cause value): vault/build/assumptions/EZD-3038a.md.

alter table public.project
  add column original_version_id uuid references public.model_version (id) on delete set null,
  add column original_reopened boolean not null default false;

comment on column public.project.original_version_id is
  'EZD-3038a: the model_version frozen as the project''s Original layout; written only by set_original_layout';
comment on column public.project.original_reopened is
  'EZD-3038a: true while the Original layout is reopened; written only by set_ and reopen_original_layout';

create function private.project_original_layout_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.original_version_id is distinct from old.original_version_id
      or new.original_reopened is distinct from old.original_reopened)
    and current_user in ('authenticated', 'anon') then
    raise exception 'original_layout_refused' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.project_original_layout_guard() from public;

create trigger project_original_layout_guard
  before update on public.project
  for each row execute function private.project_original_layout_guard();

create function private.project_original_layout_insert_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.original_version_id is not null or new.original_reopened)
    and current_user in ('authenticated', 'anon') then
    raise exception 'original_layout_refused' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.project_original_layout_insert_guard() from public;

create trigger project_original_layout_insert_guard
  before insert on public.project
  for each row execute function private.project_original_layout_insert_guard();

create function public.set_original_layout(p_project uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_user uuid;
  v_project public.project;
  v_version uuid;
begin
  perform private.require_api_gate();
  v_tenant := private.version_edit_caller(p_project);
  v_user := private.app_user_id();

  -- The project row lock: a second set waits here and then sees this one's state. NO KEY UPDATE, so a save inserting
  -- model_object rows (their foreign key takes a key-share lock on this row) under the edit_lock row is not blocked.
  select * into v_project from public.project p
  where p.id = p_project and p.tenant_id = v_tenant
  for no key update;
  if not found then
    raise exception 'project_not_found' using errcode = 'P0002';
  end if;
  if v_project.original_version_id is not null and not v_project.original_reopened then
    raise exception 'original_layout_set' using errcode = 'P0001';
  end if;

  v_version := private.make_checkpoint(p_project, v_user, 'snapshot', 'Original layout');
  update public.model_version v set is_snapshot = true where v.id = v_version;

  update public.project p
  set original_version_id = v_version, original_reopened = false
  where p.id = p_project;

  return jsonb_build_object('versionId', v_version, 'reopened', false);
end
$$;

revoke all on function public.set_original_layout(uuid) from public, anon, authenticated, service_role;
grant execute on function public.set_original_layout(uuid) to authenticated;

create function public.reopen_original_layout(p_project uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_project public.project;
begin
  perform private.require_api_gate();
  v_tenant := private.version_edit_caller(p_project);

  select * into v_project from public.project p
  where p.id = p_project and p.tenant_id = v_tenant
  for no key update;
  if not found then
    raise exception 'project_not_found' using errcode = 'P0002';
  end if;
  if v_project.original_version_id is null or v_project.original_reopened then
    raise exception 'original_layout_not_set' using errcode = 'P0001';
  end if;

  update public.project p set original_reopened = true where p.id = p_project;

  return jsonb_build_object('versionId', v_project.original_version_id, 'reopened', true);
end
$$;

revoke all on function public.reopen_original_layout(uuid) from public, anon, authenticated, service_role;
grant execute on function public.reopen_original_layout(uuid) to authenticated;
