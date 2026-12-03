-- EZD-907 (S11 Markup tools, Permissions, Decisions 4 and 6; 03c Tables markup; 13a R24 #16; 13b-round-26.md R1, R5;
-- AC-EZD-907-1..3; vault/build/assumptions/EZD-907.md Settled "The markup table", "Which coordinates markup is stored
-- in", "The lock rule on the server", "Delete and edit", "Comment pin number and bubble"): the markup layer.
-- 1. public.markup: one row per markup. target is reference, render, plan or supplier_image (this ticket writes only
--    reference); target_id is the reference's grouping id (reference_drawing.reference_id, EZD-908), so a markup stays
--    with the reference across its versions. kind is cloud, comment, arrow, dim, text or cabinet_tag (cabinet_tag is
--    EZD-917's). geometry is the markup's points in the reference DXF's own coordinates (drawn through the alignment).
--    text is null or 1 to 1,000 characters, trimmed. number is set on comments only: 1..n per reference in creation
--    order, never renumbered and never reused (reference_drawing.last_comment_number on the reference's first row
--    counts them). linked_object_id stays null here. Never alters the target (03c).
-- 2. RLS: the EZD-006 select policy and the API gate; the standard grant with no write policy, so RLS refuses every
--    direct member write. Writes go only through the definer functions below.
-- 3. public.add_markup: Add markup and the project scope. A cloud, arrow, text or dim also needs the edit lock at the
--    epoch sent (the save_objects rule, steps 6 and 7: anyone else, or a moved epoch, answers stale_lock_epoch). A
--    comment needs no lock (R24 #16) and gets the next number under a row lock on the reference.
-- 4. public.delete_markup: a cloud, arrow, text or dim delete needs Add markup and the lock; a comment is deleted by its
--    author or by anyone with Edit model, with no lock (the EZD-1112 pin rule). Hard delete.
-- 5. public.edit_markup_comment: a comment's text, by its author or anyone with Edit model, with no lock.
-- No event is written (S11 lists none for markup). No money fields (03b rule 2).

create table public.markup (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  project_id uuid not null,
  target text not null check (target in ('reference', 'render', 'plan', 'supplier_image')),
  target_id uuid not null,
  kind text not null check (kind in ('cloud', 'comment', 'arrow', 'dim', 'text', 'cabinet_tag')),
  geometry jsonb not null check (jsonb_typeof(geometry) = 'object' and pg_column_size(geometry) <= 16384),
  text text check (text is null or (char_length(text) between 1 and 1000 and text = btrim(text))),
  number integer check (number is null or number >= 1),
  linked_object_id uuid,
  author_app_user_id uuid references public.app_user (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (project_id, tenant_id) references public.project (id, tenant_id) on delete cascade,
  -- Comments are numbered; nothing else is.
  constraint markup_number_shape check ((kind = 'comment') = (number is not null))
);

create index markup_tenant_id_idx on public.markup (tenant_id);
create index markup_project_id_idx on public.markup (project_id);
create index markup_target_idx on public.markup (target, target_id);
create index markup_author_idx on public.markup (author_app_user_id);
create unique index markup_comment_number_once on public.markup (target, target_id, number) where number is not null;

alter table public.markup enable row level security;

-- EZD-006 policy template: tenant from the claim, then project scope.
create policy markup_select on public.markup
  for select to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

create policy markup_api_gate on public.markup as restrictive for all to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));

-- The standard grant (EZD-006 Step 6). No write policy: members write only through the functions below.
grant select, insert, update, delete on public.markup to authenticated;
grant select, insert, update, delete on public.markup to service_role;

comment on table public.markup is 'Data model entity: markup (03c Tables markup; EZD-907)';

-- The last comment number given on a reference (kept on its first row), so a deleted pin's number is not reused.
alter table public.reference_drawing
  add column last_comment_number integer not null default 0 check (last_comment_number >= 0);
comment on column public.reference_drawing.last_comment_number is 'EZD-907: the last comment pin number given (first row)';

-- The caller's tenant and app user, after the gate, the permission and the project scope. 42501 without the
-- permission; P0002 for a project out of scope.
create function private.markup_caller(p_project uuid, p_permission text)
returns table (tenant_id uuid, app_user_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := private.tenant_id();
  v_user uuid := private.app_user_id();
  v_membership uuid := nullif(auth.jwt() ->> 'membership_id', '')::uuid;
begin
  if v_tenant is null or v_user is null or v_membership is null then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  if not private.markup_granted(p_permission) then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  if not exists (select 1 from public.project p where p.id = p_project and p.tenant_id = v_tenant)
    or not private.can_see_project(p_project)
  then
    raise exception 'project_not_found' using errcode = 'P0002';
  end if;
  return query select v_tenant, v_user;
end
$$;

-- Whether the caller's membership holds the permission.
create function private.markup_granted(p_permission text)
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
      and up.permission_key = p_permission
      and up.granted
  )
$$;

-- The save_objects lock rule (steps 6 and 7): true when the caller holds the project's edit lock at p_lock_epoch.
-- The edit_lock row stays locked for the rest of the transaction; an expired request is applied first (EZD-125).
create function private.markup_holds_lock(p_project uuid, p_tenant uuid, p_user uuid, p_lock_epoch bigint)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_epoch bigint;
  v_holder uuid;
begin
  if p_lock_epoch is null or p_lock_epoch < 0 then
    return false;
  end if;
  select l.lock_epoch into v_epoch from public.edit_lock l where l.project_id = p_project for update;
  if not found then
    if p_lock_epoch <> 0 then
      return false;
    end if;
    insert into public.edit_lock (project_id, tenant_id) values (p_project, p_tenant)
      on conflict (project_id) do nothing;
    select l.lock_epoch into v_epoch from public.edit_lock l where l.project_id = p_project for update;
  end if;
  if private.apply_edit_lock_deadline(p_project) then
    return false;
  end if;
  select l.lock_epoch, l.holder_app_user_id into v_epoch, v_holder
  from public.edit_lock l where l.project_id = p_project;
  return not (
    v_epoch <> p_lock_epoch
    or (v_holder is not null and v_holder <> p_user)
    or (v_holder is null and v_epoch <> 0)
  );
end
$$;

-- Called only from the definer functions below.
revoke all on function private.markup_caller(uuid, text) from public, anon, authenticated;
revoke all on function private.markup_granted(text) from public, anon, authenticated;
revoke all on function private.markup_holds_lock(uuid, uuid, uuid, bigint) from public, anon, authenticated;

-- Answers { status: 'ok', id, number } or { status: 'stale_lock_epoch' }. Raises 42501 (no Add markup), P0002 (project
-- or reference not found) or 22023 (a bad kind, geometry or text).
create function public.add_markup(
  p_project uuid,
  p_reference uuid,
  p_kind text,
  p_geometry jsonb,
  p_text text,
  p_lock_epoch bigint
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_user uuid;
  v_ref uuid;
  v_text text := nullif(btrim(coalesce(p_text, '')), '');
  v_number integer;
  v_id uuid;
begin
  perform private.require_api_gate();
  select c.tenant_id, c.app_user_id into v_tenant, v_user from private.markup_caller(p_project, 'add_markup') c;

  if p_kind is null or p_kind not in ('cloud', 'comment', 'arrow', 'dim', 'text')
    or p_geometry is null or jsonb_typeof(p_geometry) <> 'object'
    or (p_kind in ('comment', 'text') and v_text is null)
  then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  select r.reference_id into v_ref
    from public.reference_drawing r
    where r.id = p_reference and r.tenant_id = v_tenant and r.project_id = p_project;
  if v_ref is null then
    raise exception 'reference_not_found' using errcode = 'P0002';
  end if;

  if p_kind <> 'comment' and not private.markup_holds_lock(p_project, v_tenant, v_user, p_lock_epoch) then
    return jsonb_build_object('status', 'stale_lock_epoch');
  end if;

  if p_kind = 'comment' then
    -- One numbering at a time per reference: its first row holds the count and is the lock.
    update public.reference_drawing r set last_comment_number = r.last_comment_number + 1
      where r.id = v_ref
      returning r.last_comment_number into v_number;
  end if;

  insert into public.markup (tenant_id, project_id, target, target_id, kind, geometry, text, number, author_app_user_id)
  values (v_tenant, p_project, 'reference', v_ref, p_kind, p_geometry, v_text, v_number, v_user)
  returning id into v_id;

  return jsonb_build_object('status', 'ok', 'id', v_id, 'number', v_number);
exception
  when check_violation then
    raise exception 'invalid_input' using errcode = '22023';
end
$$;

-- Answers { status: 'ok' } or { status: 'stale_lock_epoch' }. Raises 42501 (not allowed) or P0002 (not found).
create function public.delete_markup(p_project uuid, p_markup uuid, p_lock_epoch bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_user uuid;
  v_row public.markup%rowtype;
begin
  perform private.require_api_gate();
  select c.tenant_id, c.app_user_id into v_tenant, v_user from private.markup_caller(p_project, 'view_projects') c;

  select * into v_row from public.markup m
    where m.id = p_markup and m.tenant_id = v_tenant and m.project_id = p_project
    for update;
  if v_row.id is null then
    raise exception 'markup_not_found' using errcode = 'P0002';
  end if;

  if v_row.kind = 'comment' then
    if v_row.author_app_user_id is distinct from v_user and not private.markup_granted('edit_model') then
      raise exception 'permission_denied' using errcode = '42501';
    end if;
  else
    if not private.markup_granted('add_markup') then
      raise exception 'permission_denied' using errcode = '42501';
    end if;
    if not private.markup_holds_lock(p_project, v_tenant, v_user, p_lock_epoch) then
      return jsonb_build_object('status', 'stale_lock_epoch');
    end if;
  end if;

  delete from public.markup m where m.id = v_row.id;
  return jsonb_build_object('status', 'ok');
end
$$;

-- A comment's text, by its author or anyone with Edit model; no lock. Raises 42501, P0002 or 22023.
create function public.edit_markup_comment(p_project uuid, p_markup uuid, p_text text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_user uuid;
  v_row public.markup%rowtype;
  v_text text := nullif(btrim(coalesce(p_text, '')), '');
begin
  perform private.require_api_gate();
  select c.tenant_id, c.app_user_id into v_tenant, v_user from private.markup_caller(p_project, 'view_projects') c;

  select * into v_row from public.markup m
    where m.id = p_markup and m.tenant_id = v_tenant and m.project_id = p_project
    for update;
  if v_row.id is null or v_row.kind <> 'comment' then
    raise exception 'markup_not_found' using errcode = 'P0002';
  end if;
  if v_row.author_app_user_id is distinct from v_user and not private.markup_granted('edit_model') then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  if v_text is null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  update public.markup m set text = v_text where m.id = v_row.id;
exception
  when check_violation then
    raise exception 'invalid_input' using errcode = '22023';
end
$$;

revoke all on function public.add_markup(uuid, uuid, text, jsonb, text, bigint) from public, anon, service_role;
revoke all on function public.delete_markup(uuid, uuid, bigint) from public, anon, service_role;
revoke all on function public.edit_markup_comment(uuid, uuid, text) from public, anon, service_role;
grant execute on function public.add_markup(uuid, uuid, text, jsonb, text, bigint) to authenticated;
grant execute on function public.delete_markup(uuid, uuid, bigint) to authenticated;
grant execute on function public.edit_markup_comment(uuid, uuid, text) to authenticated;
