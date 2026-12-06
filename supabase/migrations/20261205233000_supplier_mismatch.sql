-- EZD-919 (S12 Controls Comparison table, Mismatch row, Update plan to match, Keep plan, flag to supplier; S12
-- Permissions "Update plan to match: Edit model, plus edit lock", "Keep plan, flag to supplier: Flag to supplier";
-- Decisions 1, 6, 9; S12 Entry points "Mismatch count in the N to review pill"; 03-data-model Q-0700 sent_package; 07
-- Q-0701 the sender's copy; Q-0323 order reports are cost files; AC-EZD-919-1, -2; vault/build/assumptions/EZD-919.md
-- Settled "Update plan to match", "Keep plan, flag to supplier", "Copy link", "Review pill").
-- 1. supplier_flag: one row per Keep plan, flag to supplier: the tag (a markup row), the sent_package of kind supplier
--    that carried the note, the note text, who sent it and when. Members read the rows of projects in their scope
--    (EZD-006 template); rows are written only by flag_supplier_mismatch (no insert, update or delete policy, so RLS
--    refuses member writes). No money fields (03b rule 2).
-- 2. review_item gains a ninth source, supplier_mismatch (source_ref = the tag id).
-- 3. public.flag_supplier_mismatch: Flag to supplier and project scope (Decisions 6). The tag is a supplier cabinet tag
--    of the project whose file has a supplier contact email. Writes one sent_package of kind supplier to that address
--    on the project's latest saved model version (a checkpoint when it has none), never a numbered or sent version and
--    no version.sent; its reminder is stamped as sent so the client share-link reminder sweep never picks it up. Writes
--    the supplier_flag row and resolves the tag's review item (kept, Decisions 9).
-- 4. public.settle_supplier_tag_update: after Update plan to match saved the box (save_objects), Edit model, project
--    scope and the edit lock at the epoch sent: the tag's status is linked when its code now agrees with its box,
--    mismatch otherwise, and its review item is resolved.
-- 5. public.sync_supplier_mismatches: Add markup and project scope; the screen's recompute (Settled "Review pill"): opens
--    a supplier_mismatch review item for each listed tag of the file and resolves the open items of the file's other
--    tags. A listed tag that is not a tag of the file, or that was flagged, is refused (22023).
-- 6. public.mark_supplier_flag_emailed: Flag to supplier; stamps email_sent_at on the caller's own supplier
--    sent_package once, after the email went (mark_sent_package_emailed needs Send to client).
-- 7. public.supplier_note: the signed-out supplier note page's read by token hash (anon, API gate, as
--    resolve_sent_package): the note, the company name and the project address of a live supplier sent_package.

create table public.supplier_flag (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  project_id uuid not null,
  markup_id uuid not null references public.markup (id) on delete cascade,
  sent_package_id uuid not null references public.sent_package (id) on delete cascade,
  note text not null check (char_length(note) between 1 and 1000),
  sent_by uuid references public.app_user (id) on delete set null,
  sent_at timestamptz not null default clock_timestamp(),
  foreign key (project_id, tenant_id) references public.project (id, tenant_id) on delete cascade
);

create index supplier_flag_tenant_id_idx on public.supplier_flag (tenant_id);
create index supplier_flag_project_id_idx on public.supplier_flag (project_id);
create index supplier_flag_markup_id_idx on public.supplier_flag (markup_id);
create index supplier_flag_sent_package_id_idx on public.supplier_flag (sent_package_id);
create index supplier_flag_sent_by_idx on public.supplier_flag (sent_by) where sent_by is not null;

alter table public.supplier_flag enable row level security;

-- EZD-006 policy template: tenant from the claim, then project scope.
create policy supplier_flag_select on public.supplier_flag
  for select to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

create policy supplier_flag_api_gate on public.supplier_flag as restrictive for all
  to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));

grant select, insert, update, delete on public.supplier_flag to authenticated;
grant select, insert, update, delete on public.supplier_flag to service_role;

comment on table public.supplier_flag is
  'Keep plan, flag to supplier: the note sent for a supplier cabinet tag (S12 mismatch actions; EZD-919)';

-- The ninth review source.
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
    'reference_revision',
    'supplier_mismatch'
  ));

-- Answers { status: 'ok', sent_package_id, flag_id, sent_at, expires_at, project_name, supplier: { name, email },
-- company: { name, reply_to }, sender_email } or { status: 'no_supplier_email' }. Raises 42501 (no Flag to supplier),
-- P0002 (project or tag not found) or 22023 (a bad token hash, note or expiry).
create function public.flag_supplier_mismatch(
  p_project uuid, p_tag uuid, p_token_hash text, p_note text, p_expiry_days integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_user uuid;
  v_tag public.markup%rowtype;
  v_file public.source_file%rowtype;
  v_project public.project%rowtype;
  v_tenant_row public.tenant%rowtype;
  v_version uuid;
  v_now timestamptz;
  v_expires timestamptz;
  v_id uuid;
  v_flag uuid;
  v_sender_email text;
begin
  perform private.require_api_gate();
  select c.tenant_id, c.app_user_id into v_tenant, v_user from private.markup_caller(p_project, 'flag_to_supplier') c;

  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$'
    or p_expiry_days is null or p_expiry_days not between 1 and 365
    or p_note is null or char_length(p_note) not between 1 and 1000 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  select * into v_tag from public.markup m
    where m.id = p_tag and m.tenant_id = v_tenant and m.project_id = p_project and m.kind = 'cabinet_tag'
      and m.target = 'supplier_image'
    for update;
  if v_tag.id is null then
    raise exception 'tag_not_found' using errcode = 'P0002';
  end if;

  select * into v_file from public.source_file sf
    where sf.id = v_tag.source_file_id and sf.tenant_id = v_tenant and sf.project_id = p_project;
  if v_file.id is null then
    raise exception 'tag_not_found' using errcode = 'P0002';
  end if;
  if nullif(btrim(coalesce(v_file.supplier_contact_email, '')), '') is null then
    return jsonb_build_object('status', 'no_supplier_email');
  end if;

  select * into v_project from public.project p where p.id = p_project and p.tenant_id = v_tenant;

  -- The project's latest saved version (Settled "Copy link"); a project with none gets a checkpoint of its working copy.
  select v.id into v_version from public.model_version v
    where v.project_id = p_project and v.tenant_id = v_tenant
    order by v.created_at desc, v.id desc
    limit 1;
  if v_version is null then
    v_version := private.make_checkpoint(p_project, v_user);
  end if;

  v_now := clock_timestamp();
  v_expires := v_now + make_interval(days => p_expiry_days);
  insert into public.sent_package
    (tenant_id, project_id, model_version_id, kind, recipients, note, token_hash, expires_at, created_by, created_at,
     reminder_sent_at)
  values (v_tenant, p_project, v_version, 'supplier',
    jsonb_build_array(jsonb_build_object('name', coalesce(v_file.supplier_name, ''),
      'email', btrim(v_file.supplier_contact_email))),
    p_note, p_token_hash, v_expires, v_user, v_now, v_now)
  returning id into v_id;

  insert into public.supplier_flag (tenant_id, project_id, markup_id, sent_package_id, note, sent_by, sent_at)
  values (v_tenant, p_project, v_tag.id, v_id, p_note, v_user, v_now)
  returning id into v_flag;

  perform private.resolve_review_item(p_project, 'supplier_mismatch', v_tag.id::text);

  select * into v_tenant_row from public.tenant t where t.id = v_tenant;
  select u.email into v_sender_email from public.app_user u where u.id = v_user;

  return jsonb_build_object(
    'status', 'ok',
    'tenant_id', v_tenant,
    'sent_package_id', v_id,
    'flag_id', v_flag,
    'sent_at', v_now,
    'expires_at', v_expires,
    'project_name', v_project.name,
    'supplier', jsonb_build_object('name', v_file.supplier_name, 'email', btrim(v_file.supplier_contact_email)),
    'company', jsonb_build_object(
      'name', v_tenant_row.name,
      'reply_to', nullif(btrim(v_tenant_row.contact ->> 'email'), '')),
    'sender_email', v_sender_email);
end
$$;

-- Answers { status: 'ok', tag_status } or { status: 'stale_lock_epoch' }. Raises 42501 (no Edit model), P0002 (project,
-- tag or box not found).
create function public.settle_supplier_tag_update(p_project uuid, p_tag uuid, p_lock_epoch bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_user uuid;
  v_tag public.markup%rowtype;
  v_box_code text;
  v_status text;
begin
  perform private.require_api_gate();
  select c.tenant_id, c.app_user_id into v_tenant, v_user from private.markup_caller(p_project, 'edit_model') c;

  select * into v_tag from public.markup m
    where m.id = p_tag and m.tenant_id = v_tenant and m.project_id = p_project and m.kind = 'cabinet_tag'
      and m.target = 'supplier_image' and m.linked_object_id is not null
    for update;
  if v_tag.id is null then
    raise exception 'tag_not_found' using errcode = 'P0002';
  end if;

  select btrim(coalesce(o.data -> 'attributes' ->> 'code', '')) into v_box_code from public.model_object o
    where o.project_id = p_project and o.object_id = v_tag.linked_object_id and o.tenant_id = v_tenant
      and o.type = 'cabinet_box' and not o.deleted;
  if v_box_code is null then
    raise exception 'box_not_found' using errcode = 'P0002';
  end if;

  if not private.markup_holds_lock(p_project, v_tenant, v_user, p_lock_epoch) then
    return jsonb_build_object('status', 'stale_lock_epoch');
  end if;

  v_status := case when upper(v_box_code) = upper(v_tag.code) then 'linked' else 'mismatch' end;
  update public.markup m set tag_status = v_status where m.id = v_tag.id;
  perform private.resolve_review_item(p_project, 'supplier_mismatch', v_tag.id::text);

  return jsonb_build_object('status', 'ok', 'tag_status', v_status);
end
$$;

-- Answers the number of open supplier_mismatch items of the file after the sync. Raises 42501 (no Add markup), P0002
-- (project or file not found) or 22023 (a listed id that is not an unflagged tag of the file).
create function public.sync_supplier_mismatches(p_project uuid, p_source_file uuid, p_open uuid[])
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_user uuid;
  v_open uuid[] := coalesce(p_open, '{}'::uuid[]);
  v_tag uuid;
begin
  perform private.require_api_gate();
  select c.tenant_id, c.app_user_id into v_tenant, v_user from private.markup_caller(p_project, 'add_markup') c;

  if not exists (
    select 1 from public.source_file sf
    where sf.id = p_source_file and sf.tenant_id = v_tenant and sf.project_id = p_project
  ) then
    raise exception 'source_file_not_found' using errcode = 'P0002';
  end if;
  if cardinality(v_open) > 1000 or exists (
    select 1 from unnest(v_open) as o(id)
    where not exists (
      select 1 from public.markup m
      where m.id = o.id and m.tenant_id = v_tenant and m.project_id = p_project and m.kind = 'cabinet_tag'
        and m.source_file_id = p_source_file
        and not exists (select 1 from public.supplier_flag f where f.markup_id = m.id)
    )
  ) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  foreach v_tag in array v_open loop
    perform private.add_review_item(p_project, 'supplier_mismatch', v_tag::text);
  end loop;

  for v_tag in
    select m.id from public.markup m
    where m.tenant_id = v_tenant and m.project_id = p_project and m.kind = 'cabinet_tag'
      and m.source_file_id = p_source_file and not (m.id = any (v_open))
  loop
    perform private.resolve_review_item(p_project, 'supplier_mismatch', v_tag::text);
  end loop;

  -- Every listed tag now has an open item and every other tag of the file is resolved.
  return cardinality(array(select distinct o.id from unnest(v_open) as o(id)));
end
$$;

create function public.mark_supplier_flag_emailed(p_sent_package uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := private.tenant_id();
  v_user uuid := private.app_user_id();
begin
  perform private.require_api_gate();
  if v_tenant is null or v_user is null or not private.markup_granted('flag_to_supplier') then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  update public.sent_package s
  set email_sent_at = clock_timestamp()
  where s.id = p_sent_package and s.tenant_id = v_tenant and s.created_by = v_user and s.kind = 'supplier'
    and s.email_sent_at is null;
  return found;
end
$$;

-- The supplier note page's read: one row for a live supplier link, none otherwise (unknown, revoked, expired, a
-- locked company, another kind).
create function public.supplier_note(p_token_hash text)
returns table (note text, company text, project_address text, sent_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_api_gate();

  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    return;
  end if;

  return query
  select s.note, t.name, p.address, s.created_at
  from public.sent_package s
  join public.tenant t on t.id = s.tenant_id
  join public.project p on p.id = s.project_id and p.tenant_id = s.tenant_id
  where s.token_hash = p_token_hash and s.kind = 'supplier' and s.revoked_at is null and s.expires_at > now()
    and s.note is not null
    and private.billing_mode(s.tenant_id) <> 'locked';
end
$$;

revoke all on function public.flag_supplier_mismatch(uuid, uuid, text, text, integer)
  from public, anon, authenticated, service_role;
revoke all on function public.settle_supplier_tag_update(uuid, uuid, bigint)
  from public, anon, authenticated, service_role;
revoke all on function public.sync_supplier_mismatches(uuid, uuid, uuid[])
  from public, anon, authenticated, service_role;
revoke all on function public.mark_supplier_flag_emailed(uuid) from public, anon, authenticated, service_role;
revoke all on function public.supplier_note(text) from public, anon, authenticated, service_role;
grant execute on function public.mark_supplier_flag_emailed(uuid) to authenticated;
grant execute on function public.flag_supplier_mismatch(uuid, uuid, text, text, integer) to authenticated;
grant execute on function public.settle_supplier_tag_update(uuid, uuid, bigint) to authenticated;
grant execute on function public.sync_supplier_mismatches(uuid, uuid, uuid[]) to authenticated;
grant execute on function public.supplier_note(text) to anon;
