-- EZD-1213 (S08b Send image, Copy link, Permissions "Send image to client: Send to client", Decision 7; S08b Events
-- "render.sent (new) on Send image"; 03b rule 11; 03-data-model.md#Q-0700; 07#Q-0701; vault/build/assumptions/
-- EZD-1213.md Settled rows): a client link to one client-ready render's labelled image.
--
-- 1. public.render_link: hash only, like sent_package (default grants, a deny-all policy plus the API gate, no
--    TABLE_GRANTS key). It is reached only through the two definer functions below. The render's delete removes it.
-- 2. public.create_render_link(project, render, token hash, email), authenticated: Send to client, the
--    project in scope, the render this project's and client-ready with its full file. With p_email and no client
--    email it raises no_client before anything is written. Answers the row's id and expiry, the render's paths, the
--    recipient, company, project name and the sender's email (Q-0701 sender copy). The link lives the company's
--    Defaults "Share link expiry" (tenant.defaults share_link_expiry, else the registry default of 30 days, S15d), read
--    here as client_page reads share_link_reminder_lead.
-- 3. public.resolve_render_link(token hash), anon: null for an unknown or malformed hash; { status: 'unavailable' }
--    for a locked company's link (Q-0795: "client links show 'This link isn't available'");
--    { status: 'expired', company } once expired, revoked or the render is no longer client-ready; else
--    { status: 'live', path, company } with the labelled image's path. Read only.
-- 4. Storage: a member with Send to client who can see the project writes renders/<tenant>/<project>/<render>/
--    labelled.<ext> of a client-ready render through the server only (storage_renders_labelled_insert); the
--    signed-out server reads it only behind a live link to that render while it is client-ready
--    (storage_renders_link_select, public.render_link_object_readable, anon only). No update or delete policy.

create table public.render_link (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  project_id uuid not null,
  render_id uuid not null references public.render (id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_by uuid references public.app_user (id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  foreign key (project_id, tenant_id) references public.project (id, tenant_id) on delete cascade,
  constraint render_link_expiry check (expires_at > created_at)
);

create index render_link_tenant_id_idx on public.render_link (tenant_id);
create index render_link_project_idx on public.render_link (project_id, created_at desc);
create index render_link_render_id_idx on public.render_link (render_id);
create index render_link_created_by_idx on public.render_link (created_by);

alter table public.render_link enable row level security;

create policy render_link_none on public.render_link
  for all to authenticated
  using (tenant_id = (select private.tenant_id()) and private.can_see_project(project_id) and false)
  with check (tenant_id = (select private.tenant_id()) and private.can_see_project(project_id) and false);

create policy render_link_api_gate on public.render_link as restrictive for all to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));

revoke all on public.render_link from public, anon, authenticated;
grant select, insert, update, delete on public.render_link to authenticated;
grant select, insert, update, delete on public.render_link to service_role;

comment on table public.render_link is 'A client link to one client-ready render''s labelled image, hash only (EZD-1213)';

-- The labelled image's path beside the full file: <tenant>/<project>/<render>/labelled.<ext>.
create function private.render_labelled_path(p_output_path text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_output_path ~ '/full\.(png|jpg|webp)$'
    then regexp_replace(p_output_path, '/full\.(png|jpg|webp)$', '/labelled.\1') else null end;
$$;
revoke all on function private.render_labelled_path(text) from public, anon, authenticated, service_role;

create function public.create_render_link(
  p_project uuid, p_render uuid, p_token_hash text, p_email boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_user uuid;
  v_membership uuid;
  v_project public.project;
  v_render public.render;
  v_customer public.customer;
  v_tenant_row public.tenant;
  v_sender_email text;
  v_id uuid;
  v_now timestamptz;
  v_expires timestamptz;
  v_days integer;
begin
  perform private.require_api_gate();

  v_tenant := private.tenant_id();
  v_user := private.app_user_id();
  v_membership := nullif(auth.jwt() ->> 'membership_id', '')::uuid;
  if v_tenant is null or v_user is null or v_membership is null then
    raise exception 'permission_denied' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.user_permission up
    where up.membership_id = v_membership
      and up.tenant_id = v_tenant
      and up.permission_key = 'send_to_client'
      and up.granted
  ) then
    raise exception 'permission_denied' using errcode = '42501';
  end if;

  if p_project is null or not private.can_see_project(p_project) then
    raise exception 'project_not_found' using errcode = 'P0002';
  end if;

  if p_render is null or p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$'
    or p_email is null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  select * into v_project from public.project p where p.id = p_project and p.tenant_id = v_tenant;
  if not found then
    raise exception 'project_not_found' using errcode = 'P0002';
  end if;

  select * into v_render from public.render r
  where r.id = p_render and r.project_id = p_project and r.tenant_id = v_tenant
  for share;
  if not found then
    raise exception 'render_not_found' using errcode = 'P0002';
  end if;
  if v_render.status <> 'client_ready' or private.render_labelled_path(v_render.output_path) is null then
    raise exception 'render_not_client_ready' using errcode = 'P0001';
  end if;

  if v_project.customer_id is not null then
    select * into v_customer from public.customer c
    where c.id = v_project.customer_id and c.tenant_id = v_tenant;
  end if;
  -- Send image only: Copy link makes a link with no email (assumptions EZD-1213 Settled "Recipient").
  if p_email and (v_customer.id is null or nullif(btrim(v_customer.email), '') is null) then
    raise exception 'no_client' using errcode = 'P0001';
  end if;

  select * into v_tenant_row from public.tenant t where t.id = v_tenant;
  v_days := case
    when (v_tenant_row.defaults ->> 'share_link_expiry') ~ '^[0-9]{1,3}$'
      and (v_tenant_row.defaults ->> 'share_link_expiry')::integer between 1 and 365
      then (v_tenant_row.defaults ->> 'share_link_expiry')::integer
    else 30 end;
  v_now := clock_timestamp();
  v_expires := v_now + make_interval(days => v_days);
  insert into public.render_link (tenant_id, project_id, render_id, token_hash, expires_at, created_by, created_at)
  values (v_tenant, p_project, p_render, p_token_hash, v_expires, v_user, v_now)
  returning id into v_id;

  select u.email into v_sender_email from public.app_user u where u.id = v_user;

  return jsonb_build_object(
    'render_link_id', v_id,
    'tenant_id', v_tenant,
    'sender_id', v_user,
    'expires_at', v_expires,
    'output_path', v_render.output_path,
    'labelled_path', private.render_labelled_path(v_render.output_path),
    'project_name', v_project.name,
    'recipient', case when v_customer.id is null then null
      else jsonb_build_object('name', v_customer.name, 'email', v_customer.email) end,
    'company', jsonb_build_object(
      'name', v_tenant_row.name,
      'reply_to', nullif(btrim(v_tenant_row.contact ->> 'email'), '')),
    'sender_email', v_sender_email);
end
$$;

revoke all on function public.create_render_link(uuid, uuid, text, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.create_render_link(uuid, uuid, text, boolean) to authenticated;

comment on function public.create_render_link(uuid, uuid, text, boolean) is
  'Send image and Copy link on the Render view: a client link to one client-ready render (EZD-1213)';

create function public.resolve_render_link(p_token_hash text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.render_link;
  v_render public.render;
  v_company text;
begin
  perform private.require_api_gate();

  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    return null;
  end if;

  select * into v_row from public.render_link l where l.token_hash = p_token_hash;
  if not found then
    return null;
  end if;
  -- EZD-1711 (Q-0795): a locked company's link is not available.
  if private.billing_mode(v_row.tenant_id) = 'locked' then
    return jsonb_build_object('status', 'unavailable');
  end if;
  if not exists (select 1 from public.project p where p.id = v_row.project_id and p.tenant_id = v_row.tenant_id) then
    return null;
  end if;

  select t.name into v_company from public.tenant t where t.id = v_row.tenant_id;
  select * into v_render from public.render r
  where r.id = v_row.render_id and r.tenant_id = v_row.tenant_id and r.project_id = v_row.project_id;

  if v_row.revoked_at is not null or v_row.expires_at <= now()
    or v_render.id is null or v_render.status <> 'client_ready'
    or private.render_labelled_path(v_render.output_path) is null then
    return jsonb_build_object('status', 'expired', 'company', v_company);
  end if;

  return jsonb_build_object(
    'status', 'live',
    'company', v_company,
    'path', private.render_labelled_path(v_render.output_path));
end
$$;

revoke all on function public.resolve_render_link(text) from public, anon, authenticated, service_role;
grant execute on function public.resolve_render_link(text) to anon;

comment on function public.resolve_render_link(text) is
  'The signed-out answer of a render-only client link: live with the labelled image path, expired, or null (EZD-1213)';

-- 4. Storage
create function private.render_labelled_upload_allowed(p_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_parts text[]; v_membership uuid;
begin
  if p_name is null or p_name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/labelled\.(png|jpg|webp)$' then
    return false;
  end if;
  v_parts := string_to_array(p_name, '/');
  if private.tenant_id() is null or v_parts[1] is distinct from private.tenant_id()::text then return false; end if;
  v_membership := nullif(auth.jwt() ->> 'membership_id', '')::uuid;
  if v_membership is null or not exists (select 1 from public.user_permission up
      where up.membership_id = v_membership and up.tenant_id = private.tenant_id()
        and up.permission_key = 'send_to_client' and up.granted) then
    return false;
  end if;
  if not private.can_see_project(v_parts[2]::uuid) then return false; end if;
  return exists (
    select 1 from public.render r
    where r.id = v_parts[3]::uuid and r.project_id = v_parts[2]::uuid and r.tenant_id = private.tenant_id()
      and r.status = 'client_ready'
      and private.render_labelled_path(r.output_path) = p_name);
end $$;
revoke all on function private.render_labelled_upload_allowed(text) from public, anon, authenticated, service_role;
grant execute on function private.render_labelled_upload_allowed(text) to authenticated;

create policy storage_renders_labelled_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'renders'
    and (select private.storage_request_from_server())
    and private.render_labelled_upload_allowed(name)
  );

create function public.render_link_object_readable(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- Guards a direct API call (B9); inside a Storage request it passes, and the next line checks the header there.
  perform private.require_api_gate();
  if p_name is null or array_length(storage.foldername(p_name), 1) <> 3 then
    return false;
  end if;
  return private.storage_request_from_server()
    and exists (
      select 1
      from public.render_link l
      join public.render r on r.id = l.render_id and r.tenant_id = l.tenant_id and r.project_id = l.project_id
      where l.tenant_id::text = (storage.foldername(p_name))[1]
        and l.project_id::text = (storage.foldername(p_name))[2]
        and l.render_id::text = (storage.foldername(p_name))[3]
        and l.revoked_at is null
        and l.expires_at > now()
        and r.status = 'client_ready'
        and private.render_labelled_path(r.output_path) = p_name
        and private.billing_mode(l.tenant_id) <> 'locked');
end
$$;

revoke all on function public.render_link_object_readable(text) from public, anon, authenticated, service_role;
grant execute on function public.render_link_object_readable(text) to anon;

comment on function public.render_link_object_readable(text) is
  'Storage policy check: the path is the labelled image of a client-ready render behind a live render link and the request is the server''s (EZD-1213)';

create policy storage_renders_link_select on storage.objects
  for select to anon
  using (bucket_id = 'renders' and public.render_link_object_readable(name));
