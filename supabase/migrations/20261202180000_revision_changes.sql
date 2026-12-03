-- EZD-718 (09h Revision rules "Changed objects clouded with delta tag automatically; revision block and log update on
-- each sheet"; S13 Validation "Numbering"; 03c permit_revision delta_object_ids; Q-0200; 13b R3; 07 revision.created,
-- Q-0190; AC-EZD-718-1; vault/build/assumptions/EZD-718.md Settled rows "Where the changed-object set is kept",
-- "Which objects count as changed", "revision.created payload"): the changed-object set and each revision's delta.
--
-- 1. public.revision_change: per project, the object ids written or removed since the last sent revision (kept as a
--    set while editing; no full-model diff on save). Members read their scope's rows (EZD-006 template); no member
--    write policy: only the triggers below write it.
-- 2. private.revision_change_track, AFTER INSERT OR UPDATE on model_object: once Rev 0 is issued, every object a save
--    (or revert, import, issue) writes joins the set, except sheet sets and revision clouds. A sheet set adds instead
--    its sheet text, keynotes and callouts that were added, changed or removed (their own ids; a sheet's manual cloud
--    is not a change). Covers save_objects, save_objects_resolving and every other writer without redefining them.
-- 3. private.revision_draft(project): the set less the ids whose saved state equals their row in the last sent
--    revision's frozen version (an undone change loses its cloud). A removed object that was in that version stays
--    (clouded at its old outline); an object added and removed since stays out.
-- 4. private.permit_revision_delta, BEFORE INSERT on permit_revision (issue_permit_set and send_to_client both insert
--    there under the edit_lock row lock, after the checkpoint): Rev N > 0 takes the draft as delta_object_ids, Rev 0
--    takes none; then the set is emptied. A revision sent with no description takes the note typed under the log's
--    draft row (the permit set's revisionNote for that number).
-- 5. private.permit_revision_created, AFTER INSERT on permit_revision: the revision.created event_log row for Rev 1+
--    (rev no and changed object ids; image urls and quantity changes stay empty until screen 14 and takeoff fill
--    them; no EZ Binder delivery in v1, Q-0190).
-- 6. public.revision_draft_objects(project): the draft for the Sheets screen (clouds, sheet Δ marks, the draft log
--    row), for a member who can see the project.
-- 7. public.revision_removed_objects(project): the draft's removed objects as stored in the last sent revision's
--    frozen version, so the Sheets screen clouds each at its old outline (Settled "Which objects count as changed").
-- 8. private.revision_cloud_number, BEFORE INSERT OR UPDATE on model_object (Settled "Clouds added or removed by
--    hand": a manual cloud gets the number of the revision it is drawn in): a manual plan revision_cloud saved with
--    no number once Rev 0 is issued takes the draft number (the highest rev_no + 1); a later save of a numbered cloud
--    keeps its number (the editor, which never learns it, sends null). None before Rev 0. Every frozen version from
--    then on carries the number, so the plan, the sheets and the issued PDF show it.

-- 1. revision_change
create table public.revision_change (
  project_id uuid not null,
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  object_id uuid not null,
  changed_at timestamptz not null default now(),
  primary key (project_id, object_id),
  foreign key (project_id, tenant_id) references public.project (id, tenant_id) on delete cascade
);

create index revision_change_tenant_id_idx on public.revision_change (tenant_id);

alter table public.revision_change enable row level security;

create policy revision_change_select on public.revision_change for select to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

create policy revision_change_api_gate on public.revision_change as restrictive for all to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));

-- The standard grant (EZD-006 Step 6); with no insert, update or delete policy RLS refuses every member write.
grant select, insert, update, delete on public.revision_change to authenticated;
grant select, insert, update, delete on public.revision_change to service_role;

comment on table public.revision_change is 'EZD-718: objects changed since the last sent revision (09h Revision rules)';

-- A sheet set's notes other than clouds, by id, from its data ('[]' when it has none or is removed).
create function private.revision_sheet_notes(p_data jsonb, p_deleted boolean)
returns table (id text, note jsonb)
language sql
immutable
set search_path = ''
as $$
  select lower(e ->> 'id'), e
  from jsonb_array_elements(
    case when not p_deleted and jsonb_typeof(p_data -> 'annotations') = 'array' then p_data -> 'annotations'
      else '[]'::jsonb end) as e
  where jsonb_typeof(e) = 'object'
    and coalesce(e ->> 'kind', '') <> 'cloud'
    and coalesce(e ->> 'id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
$$;

revoke all on function private.revision_sheet_notes(jsonb, boolean) from public;

-- 2. The set grows with each save after Rev 0.
create function private.revision_change_track()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.permit_revision r where r.project_id = new.project_id) then
    return null;
  end if;
  if new.type = 'sheet_set' then
    insert into public.revision_change (project_id, tenant_id, object_id)
    select new.project_id, new.tenant_id, coalesce(n.id, o.id)::uuid
    from private.revision_sheet_notes(new.data, new.deleted) n
    full join (
      select * from private.revision_sheet_notes(
        case when tg_op = 'UPDATE' then old.data else '{}'::jsonb end,
        case when tg_op = 'UPDATE' then old.deleted else true end)
    ) o on o.id = n.id
    where n.note is distinct from o.note
    on conflict (project_id, object_id) do update set changed_at = now();
  elsif new.type <> 'revision_cloud' then
    if tg_op = 'UPDATE' and new.data = old.data and new.deleted = old.deleted and new.type = old.type then
      return null;
    end if;
    insert into public.revision_change (project_id, tenant_id, object_id)
    values (new.project_id, new.tenant_id, new.object_id)
    on conflict (project_id, object_id) do update set changed_at = now();
  end if;
  return null;
end
$$;

revoke all on function private.revision_change_track() from public;

create trigger revision_change_track
  after insert or update on public.model_object
  for each row execute function private.revision_change_track();

-- 3. The draft: the set less what equals the last sent revision's frozen version.
create function private.revision_draft(p_project uuid)
returns uuid[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_prev jsonb;
begin
  select v.model_json -> 'objects' into v_prev
  from public.permit_revision r
  join public.model_version v on v.id = r.model_version_id
  where r.project_id = p_project
  order by r.rev_no desc
  limit 1;
  if not found then
    return '{}'::uuid[];
  end if;
  if jsonb_typeof(v_prev) is distinct from 'array' then
    v_prev := '[]'::jsonb;
  end if;
  return coalesce((
    with then_objects as (
      select lower(x ->> 'id') as id, jsonb_build_object('type', x -> 'type', 'data', x -> 'data') as v
      from jsonb_array_elements(v_prev) as x
      where x ->> 'type' is distinct from 'sheet_set'
    ),
    then_notes as (
      select n.id, n.note as v
      from jsonb_array_elements(v_prev) as x,
        lateral private.revision_sheet_notes(x -> 'data', false) as n
      where x ->> 'type' = 'sheet_set'
    ),
    now_notes as (
      select n.id, n.note as v
      from public.model_object o,
        lateral private.revision_sheet_notes(o.data, o.deleted) as n
      where o.project_id = p_project and o.type = 'sheet_set'
    )
    select array_agg(c.object_id order by c.object_id)
    from public.revision_change c
    where c.project_id = p_project
      and coalesce(
        (select jsonb_build_object('type', o.type, 'data', o.data) from public.model_object o
         where o.project_id = p_project and o.object_id = c.object_id and not o.deleted and o.type <> 'sheet_set'),
        (select nn.v from now_notes nn where nn.id = c.object_id::text limit 1))
      is distinct from coalesce(
        (select t.v from then_objects t where t.id = c.object_id::text limit 1),
        (select tn.v from then_notes tn where tn.id = c.object_id::text limit 1))
  ), '{}'::uuid[]);
end
$$;

revoke all on function private.revision_draft(uuid) from public;

-- 4. Each revision's delta.
create function private.permit_revision_delta()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.permit_revision r where r.project_id = new.project_id and r.rev_no < new.rev_no) then
    new.delta_object_ids := private.revision_draft(new.project_id);
  else
    new.delta_object_ids := '{}'::uuid[];
  end if;
  -- The note typed under the draft row (the permit set's revisionNote for this number), when the send gave none.
  if new.description is null then
    select nullif(btrim(o.data -> 'revisionNote' ->> 'text'), '') into new.description
    from public.model_object o
    where o.project_id = new.project_id and o.type = 'sheet_set' and not o.deleted and o.data ->> 'kind' = 'permit'
      and jsonb_typeof(o.data -> 'revisionNote' -> 'rev') = 'number'
      and (o.data -> 'revisionNote' ->> 'rev')::numeric = new.rev_no
    order by o.object_id
    limit 1;
    if char_length(new.description) > 500 then
      new.description := null;
    end if;
  end if;
  delete from public.revision_change c where c.project_id = new.project_id;
  return new;
end
$$;

revoke all on function private.permit_revision_delta() from public;

create trigger permit_revision_delta
  before insert on public.permit_revision
  for each row execute function private.permit_revision_delta();

-- 5. revision.created (07 Hooks: rev no, changed objects, before/after images, quantity changes).
create function private.permit_revision_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.rev_no > 0 then
    perform private.write_event_log_as('revision.created', new.tenant_id, new.issued_by, 'project', new.project_id,
      jsonb_build_object(
        'permit_revision_id', new.id,
        'rev_no', new.rev_no,
        'model_version_id', new.model_version_id,
        'sent_to', new.sent_to,
        'changed_object_ids', to_jsonb(new.delta_object_ids),
        'before_image_urls', '[]'::jsonb,
        'after_image_urls', '[]'::jsonb,
        'quantity_changes', '[]'::jsonb),
      null);
  end if;
  return null;
end
$$;

revoke all on function private.permit_revision_created() from public;

create trigger permit_revision_created
  after insert on public.permit_revision
  for each row execute function private.permit_revision_created();

-- 6. The draft for the Sheets screen.
create function public.revision_draft_objects(p_project uuid)
returns uuid[]
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_api_gate();
  if private.tenant_id() is null or private.app_user_id() is null then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  if p_project is null or not private.can_see_project(p_project)
    or not exists (select 1 from public.project p where p.id = p_project and p.tenant_id = private.tenant_id())
  then
    raise exception 'project_not_found' using errcode = 'P0002';
  end if;
  return private.revision_draft(p_project);
end
$$;

revoke all on function public.revision_draft_objects(uuid) from public, anon, authenticated, service_role;
grant execute on function public.revision_draft_objects(uuid) to authenticated;

-- 7. The removed objects of the draft, as they were.
create function public.revision_removed_objects(p_project uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_prev jsonb;
begin
  perform private.require_api_gate();
  if private.tenant_id() is null or private.app_user_id() is null then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  if p_project is null or not private.can_see_project(p_project)
    or not exists (select 1 from public.project p where p.id = p_project and p.tenant_id = private.tenant_id())
  then
    raise exception 'project_not_found' using errcode = 'P0002';
  end if;
  select v.model_json -> 'objects' into v_prev
  from public.permit_revision r
  join public.model_version v on v.id = r.model_version_id
  where r.project_id = p_project
  order by r.rev_no desc
  limit 1;
  if not found or jsonb_typeof(v_prev) is distinct from 'array' then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(
      jsonb_build_object('id', lower(x ->> 'id'), 'type', x -> 'type', 'schema_version', x -> 'schema_version',
        'data', x -> 'data')
      order by lower(x ->> 'id'))
    from jsonb_array_elements(v_prev) as x
    where lower(x ->> 'id') = any (select d::text from unnest(private.revision_draft(p_project)) as d)
      and not exists (
        select 1 from public.model_object o
        where o.project_id = p_project and o.object_id::text = lower(x ->> 'id') and not o.deleted)
  ), '[]'::jsonb);
end
$$;

revoke all on function public.revision_removed_objects(uuid) from public, anon, authenticated, service_role;
grant execute on function public.revision_removed_objects(uuid) to authenticated;

-- 8. A manual plan cloud's number.
create function private.revision_cloud_number()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_next integer;
begin
  if new.type <> 'revision_cloud' or new.deleted
    or new.data -> 'attributes' ->> 'source' is distinct from 'manual'
    or jsonb_typeof(new.data -> 'attributes' -> 'rev') is distinct from 'null'
  then
    return new;
  end if;
  if tg_op = 'UPDATE' and jsonb_typeof(old.data -> 'attributes' -> 'rev') = 'number' then
    new.data := jsonb_set(new.data, '{attributes,rev}', old.data -> 'attributes' -> 'rev');
    return new;
  end if;
  -- Numbered when drawn: a cloud drawn before Rev 0 and saved again later stays unnumbered.
  if tg_op = 'UPDATE' then
    return new;
  end if;
  select max(r.rev_no) + 1 into v_next from public.permit_revision r where r.project_id = new.project_id;
  if v_next is not null then
    new.data := jsonb_set(new.data, '{attributes,rev}', to_jsonb(v_next));
  end if;
  return new;
end
$$;

revoke all on function private.revision_cloud_number() from public;

create trigger revision_cloud_number
  before insert or update on public.model_object
  for each row execute function private.revision_cloud_number();
