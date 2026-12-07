-- EZD-1006 (S07 Controls "Save view", "Saved view row", "Saved view rename / delete / update"; S07 Permissions "Save
-- view, rename/delete saved views: Edit model. No edit lock needed."; 03c camera_view; AC-EZD-1006-1;
-- vault/build/assumptions/EZD-1006.md Settled rows; CLAUDE.md rule 4).
--
-- 1. public.camera_view: one saved camera of a project. 03c's columns (project_id, name, mode, position, target, fov,
--    eye_height, thumb_path, created_by) plus tenant_id, id, created_at, updated_at (Settled "camera_view has no
--    tenant_id"), and `up` and `half_height` (Open row: the trackball camera may roll and an ortho view's scale is its
--    half height, so 03c's columns alone cannot give back the same camera). Numbers are double precision, so a
--    restore round-trips within 1e-6 (Settled "Restores the same camera").
-- 2. RLS: the EZD-006 template (tenant from the claim, then project scope) and the API gate. Writes also need the
--    member's own Edit model switch (no edit lock).
-- 3. Thumbnails: media `<tenant_id>/<project_id>/views/<camera_view_id>/<uuid>.webp`, written and removed only by the
--    server (`private.storage_request_from_server()`, a direct upload like the logo), for a member with Edit model, on
--    a project in scope, for a camera_view row of that project. A new name on each capture (uploads never overwrite).

create table public.camera_view (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  project_id uuid not null,
  name text not null check (char_length(name) between 1 and 80 and name = btrim(name)),
  mode text not null check (mode in ('orbit', 'walk', 'ortho')),
  position double precision[] not null check (cardinality(position) = 3 and array_position(position, null) is null),
  target double precision[] not null check (cardinality(target) = 3 and array_position(target, null) is null),
  up double precision[] not null check (cardinality(up) = 3 and array_position(up, null) is null),
  fov double precision not null check (fov > 0 and fov < 180),
  half_height double precision check (half_height is null or half_height > 0),
  eye_height double precision check (eye_height is null or eye_height > 0),
  thumb_path text,
  created_by uuid references public.app_user (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (project_id, tenant_id) references public.project (id, tenant_id) on delete cascade,
  -- An ortho view keeps its scale; a walk view its eye height.
  constraint camera_view_ortho_scale check ((mode = 'ortho') = (half_height is not null)),
  constraint camera_view_walk_eye check ((mode = 'walk') = (eye_height is not null)),
  constraint camera_view_thumb_path_check check (
    thumb_path is null
    or thumb_path ~ ('^' || tenant_id::text || '/' || project_id::text || '/views/' || id::text
      || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$'))
);

create index camera_view_tenant_id_idx on public.camera_view (tenant_id);
create index camera_view_project_id_idx on public.camera_view (project_id, created_at);
create index camera_view_created_by_idx on public.camera_view (created_by);

alter table public.camera_view enable row level security;

-- The member's Edit model switch, read live per statement (as K2 in 20261026120002_create_storage_buckets.sql). Only
-- the Storage helpers below call it: table policies check tenant and project scope only (EZD-102 D4); the routes
-- check Edit model before any change (Q-0323 (1) lets Storage policies read their screen switch).
create function private.camera_view_granted()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_permission up
    where up.membership_id = nullif(auth.jwt() ->> 'membership_id', '')::uuid
      and up.tenant_id = private.tenant_id()
      and up.permission_key = 'edit_model'
      and up.granted
  )
$$;
revoke all on function private.camera_view_granted() from public;
grant execute on function private.camera_view_granted() to authenticated;

create policy camera_view_select on public.camera_view
  for select to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

create policy camera_view_insert on public.camera_view
  for insert to authenticated
  with check (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

create policy camera_view_update on public.camera_view
  for update to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  )
  with check (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

create policy camera_view_delete on public.camera_view
  for delete to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

create policy camera_view_api_gate on public.camera_view as restrictive for all to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));

grant select, insert, update, delete on public.camera_view to authenticated;
grant select, insert, update, delete on public.camera_view to service_role;

comment on table public.camera_view is 'Data model entity: camera_view (03c Tables camera_view; EZD-1006)';

-- A row's project, tenant and id never change; updated_at follows every update.
create function private.camera_view_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id or new.tenant_id is distinct from old.tenant_id
    or new.project_id is distinct from old.project_id or new.created_by is distinct from old.created_by
    or new.created_at is distinct from old.created_at
  then
    raise exception 'camera_view_fixed_columns' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end
$$;
revoke all on function private.camera_view_touch() from public;

create trigger camera_view_touch
  before update on public.camera_view
  for each row execute function private.camera_view_touch();

-- A thumbnail object name the caller may write or remove: the views path of a camera_view row in the caller's company,
-- on a project in scope, with Edit model.
create function private.camera_view_thumb_allowed(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_parts text[];
  v_tenant uuid := private.tenant_id();
begin
  if v_tenant is null or p_name is null or p_name !~ ('^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
      || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/views'
      || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
      || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$')
  then
    return false;
  end if;
  v_parts := string_to_array(p_name, '/');
  if v_parts[1] is distinct from v_tenant::text then return false; end if;
  if not private.camera_view_granted() then return false; end if;
  if not private.can_see_project(v_parts[2]::uuid) then return false; end if;
  return exists (
    select 1 from public.camera_view v
    where v.id = v_parts[4]::uuid and v.project_id = v_parts[2]::uuid and v.tenant_id = v_tenant
  );
end
$$;
revoke all on function private.camera_view_thumb_allowed(text) from public;
grant execute on function private.camera_view_thumb_allowed(text) to authenticated;

create policy storage_media_view_thumb_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'media'
    and (select private.storage_request_from_server())
    and current_setting('storage.operation', true) = 'storage.object.upload'
    and private.camera_view_thumb_allowed(name)
  );

-- Removal of an old thumbnail on overwrite and delete. The row may already be gone on delete, so only the path, the
-- tenant, the project scope and the switch are checked here.
create function private.camera_view_thumb_removable(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_parts text[];
  v_tenant uuid := private.tenant_id();
begin
  if v_tenant is null or p_name is null or p_name !~ ('^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
      || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/views'
      || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
      || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$')
  then
    return false;
  end if;
  v_parts := string_to_array(p_name, '/');
  if v_parts[1] is distinct from v_tenant::text then return false; end if;
  if not private.camera_view_granted() then return false; end if;
  return private.can_see_project(v_parts[2]::uuid);
end
$$;
revoke all on function private.camera_view_thumb_removable(text) from public;
grant execute on function private.camera_view_thumb_removable(text) to authenticated;

create policy storage_media_view_thumb_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'media'
    and (select private.storage_request_from_server())
    and private.camera_view_thumb_removable(name)
  );
