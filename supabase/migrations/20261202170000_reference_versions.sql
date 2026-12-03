-- EZD-908 (S11 Upload new version; S11 Decisions 1, 2; AC-EZD-908-1; vault/build/assumptions/EZD-908.md Settled
-- "Versions and the current one", "What a new version copies", "New rev badge and the review pill", "From
-- [Architect]", "Event"): reference versions.
-- 1. reference_drawing gains the version columns. One row per version. reference_id names the reference: the first
--    version's own id (a trigger sets it when an insert leaves it null, so the first upload path is unchanged).
--    is_current marks one row per reference (partial unique index); the first upload is current. decision (null,
--    kept or accepted) and decided_at are EZD-910's. source_name is the optional "From" name (0 to 120 characters;
--    stored null when blank). version_no is unique per reference.
-- 2. review_item gains an eighth source, reference_revision (after orphan_flag), whose source_ref is the new
--    version's row id. EZD-910's Keep or Accept resolves it.
-- 3. public.save_reference_version: the reference_convert job's write of a new version (secret key; service_role
--    only). In one transaction it checks the reference is the job's tenant and project, locks the reference's first
--    row, writes the version as 1 + the highest, not current, with the current version's alignment and floor, opens
--    the review item (ready conversions only) and writes reference.version_uploaded with the job's creator as actor.
--    Run twice for the same file, it updates the same row's conversion columns and adds nothing.
-- No money fields (03b rule 2). Members still have no write policy on reference_drawing.

alter table public.reference_drawing
  add column reference_id uuid references public.reference_drawing (id) on delete cascade,
  add column is_current boolean not null default true,
  add column decision text check (decision is null or decision in ('kept', 'accepted')),
  add column decided_at timestamptz,
  add column source_name text check (source_name is null or char_length(source_name) between 1 and 120),
  add constraint reference_drawing_decision_shape check ((decision is null) = (decided_at is null));

update public.reference_drawing set reference_id = id where reference_id is null;

-- The first version points to itself; a later version names the first.
create function private.reference_drawing_reference_id()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.reference_id is null then
    new.reference_id := new.id;
  end if;
  return new;
end
$$;
revoke all on function private.reference_drawing_reference_id() from public;

create trigger reference_drawing_reference_id
  before insert on public.reference_drawing
  for each row execute function private.reference_drawing_reference_id();

-- Always set (the trigger runs before the check). A check rather than not null, so an insert may leave it out.
alter table public.reference_drawing
  add constraint reference_drawing_reference_id_set check (reference_id is not null);

create index reference_drawing_reference_id_idx on public.reference_drawing (reference_id);
create unique index reference_drawing_one_current on public.reference_drawing (reference_id) where is_current;
create unique index reference_drawing_version_once on public.reference_drawing (reference_id, version_no);

comment on column public.reference_drawing.reference_id is 'EZD-908: the reference (its first version''s id)';
comment on column public.reference_drawing.is_current is 'EZD-908: the version the plan draws (one per reference)';
comment on column public.reference_drawing.decision is 'EZD-908/910: null, kept or accepted';
comment on column public.reference_drawing.source_name is 'EZD-908: who the file is from (S11 "From [Architect]")';

-- The eighth review source.
alter table public.review_item
  drop constraint review_item_source_check,
  add constraint review_item_source_check check (source in (
    'render_approval',
    'translation',
    'field_conflict',
    'field_measure',
    'client_comment',
    'code_warning',
    'orphan_flag',
    'reference_revision'
  ));

create function public.save_reference_version(
  p_job uuid,
  p_source_file uuid,
  p_reference uuid,
  p_rev_label text,
  p_source_name text,
  p_status text,
  p_error text,
  p_units text,
  p_layer_state jsonb,
  p_convert_status jsonb,
  p_not_read jsonb,
  p_manifest_path text
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_job public.job%rowtype;
  v_ref uuid;
  v_current public.reference_drawing%rowtype;
  v_id uuid;
  v_version integer;
begin
  select * into v_job from public.job j where j.id = p_job;
  if v_job.id is null or v_job.project_id is null then
    raise exception 'job_not_found' using errcode = 'P0002';
  end if;

  -- The reference must be the job's own tenant and project; its first row is the lock.
  select r.reference_id into v_ref
    from public.reference_drawing r
    where r.id = p_reference and r.tenant_id = v_job.tenant_id and r.project_id = v_job.project_id;
  if v_ref is null then
    raise exception 'reference_not_found' using errcode = 'P0002';
  end if;
  perform 1 from public.reference_drawing r where r.id = v_ref for update;

  -- Run twice: the same file's row is updated in place; no new version, item or event.
  select r.id into v_id
    from public.reference_drawing r
    where r.source_file_id = p_source_file and r.tenant_id = v_job.tenant_id;
  if v_id is not null then
    update public.reference_drawing r
      set status = p_status, error = p_error, units = p_units, layer_state = coalesce(p_layer_state, '[]'::jsonb),
          convert_status = coalesce(p_convert_status, '{}'::jsonb), not_read = coalesce(p_not_read, '{}'::jsonb),
          manifest_path = p_manifest_path, job_id = p_job
      where r.id = v_id and r.reference_id = v_ref;
    if not found then
      raise exception 'reference_not_found' using errcode = 'P0002';
    end if;
    return v_id;
  end if;

  select * into v_current from public.reference_drawing r where r.reference_id = v_ref and r.is_current;
  select coalesce(max(r.version_no), 0) + 1 into v_version
    from public.reference_drawing r where r.reference_id = v_ref;

  insert into public.reference_drawing (
    tenant_id, project_id, source_file_id, job_id, reference_id, version_no, rev_label, source_name, is_current,
    status, error, units, layer_state, convert_status, not_read, manifest_path, alignment, floor_id
  ) values (
    v_job.tenant_id, v_job.project_id, p_source_file, p_job, v_ref, v_version, p_rev_label,
    nullif(btrim(coalesce(p_source_name, '')), ''), false,
    p_status, p_error, p_units, coalesce(p_layer_state, '[]'::jsonb), coalesce(p_convert_status, '{}'::jsonb),
    coalesce(p_not_read, '{}'::jsonb), p_manifest_path, v_current.alignment, v_current.floor_id
  )
  returning id into v_id;

  if p_status = 'ready' then
    perform private.add_review_item(v_job.project_id, 'reference_revision', v_id::text);
  end if;

  perform private.write_event_log_as('reference.version_uploaded', v_job.tenant_id, v_job.created_by, 'project',
    v_job.project_id,
    jsonb_build_object('referenceId', v_ref, 'version', v_version, 'revLabel', p_rev_label), null);

  return v_id;
end
$$;

revoke all on function public.save_reference_version(uuid, uuid, uuid, text, text, text, text, text, jsonb, jsonb,
  jsonb, text) from public, anon, authenticated;
grant execute on function public.save_reference_version(uuid, uuid, uuid, text, text, text, text, text, jsonb, jsonb,
  jsonb, text) to service_role;
