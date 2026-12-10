-- EZD-1206 (S07 Controls "Send options to client | Inspector, primary | Emails the client a share link to options A/B/C
-- (3D layout snapshot per option plus any client-ready renders). Cost data never included. Freezes the sent version as
-- 'Version N'"; S07 "Option status pill"; S07 Events "version.sent on Send options to client"; AC-EZD-1206-1;
-- vault/build/assumptions/EZD-1206.md Settled rows; Q-0700; 13b R2; CLAUDE.md rule 4).
-- 1. send_to_client takes the composer's option groups in p_shared.optionGroups ([{groupId, uploadId, specs}]) and
--    freezes each from the checkpoint it makes: the group's options (id, label, name, spec line) and the exports
--    paths of the option's 1600 px and 400 px snapshots, <tenant>/<project>/sent/<sent_package>/option-<L>-1600.jpg
--    and -400.jpg. The server copies the uploads there after the call, before the email, and emits
--    design_option.updated (status sent) per option (a sink event, so not written here: event-log-writes W2). One
--    option_group selection_offer per group, in the send's transaction.
-- 2. Storage: a member with Send to client who can see the project uploads the snapshots to
--    media/<tenant>/<project>/option-snapshots/<upload>/<L>-1600.jpg and -400.jpg, and copies them into the sent
--    folder of a client send they made in the last 15 minutes. The signed-out server may sign those sent files only
--    behind a live client link (the client page's option thumbnails). Server requests only (the gate header).
-- 3. design_option_send_status: per option group of the project, the newest client send that carried it (Version N),
--    for the S07 status pill. client_option_groups: the signed-out client page's option groups (label, name, spec line,
--    snapshot paths, the client's choice). Neither reads a cost line.

-- 1. send_to_client, and sent_package.shared may hold optionGroups
alter table public.sent_package drop constraint sent_package_shared_keys_check,
  add constraint sent_package_shared_keys_check check (
    shared is null or (shared - array['offers', 'renders', 'sheets', 'optionGroups']) = '{}'::jsonb);

create or replace function public.send_to_client(
  p_project uuid, p_token_hash text, p_note text, p_expiry_days integer, p_ip inet default null,
  p_sheet_set_kind text default null, p_sheet_set_id uuid default null, p_shared jsonb default null)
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
  v_customer public.customer;
  v_tenant_row public.tenant;
  v_version uuid;
  v_holder_id uuid;
  v_holder jsonb := null;
  v_holder_name text;
  v_saved_at timestamptz;
  v_now timestamptz;
  v_id uuid;
  v_expires timestamptz;
  v_sender_email text;
  v_no integer;
  v_rev integer;
  v_prev public.sent_package;
  -- EZD-1206: the option groups as frozen, and the loop's rows.
  v_groups jsonb := '[]'::jsonb;
  v_group jsonb;
  v_options jsonb;
  v_offer uuid;
  v_shared jsonb;
  v_opt jsonb;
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

  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$'
    or p_expiry_days is null or p_expiry_days not between 1 and 365
    or (p_note is not null and char_length(p_note) not between 1 and 1000)
    or (p_sheet_set_kind is not null and p_sheet_set_kind not in ('permit', 'client'))
    or (p_sheet_set_id is not null and p_sheet_set_kind is null)
    -- EZD-1215: what the send shares, built by the server from the composer's ticks (offers, renders, sheets only).
    or (p_shared is not null and (
      jsonb_typeof(p_shared) <> 'object'
      or (p_shared - array['offers', 'renders', 'sheets', 'optionGroups']) <> '{}'::jsonb
      -- EZD-1206: the option groups to send, each with the upload of its snapshots (at most 10 groups).
      or (p_shared ? 'optionGroups' and (jsonb_typeof(p_shared -> 'optionGroups') <> 'array'
        or jsonb_array_length(p_shared -> 'optionGroups') > 10))
      or (p_shared ? 'offers' and (jsonb_typeof(p_shared -> 'offers') <> 'array'
        or jsonb_array_length(p_shared -> 'offers') > 50))
      or (p_shared ? 'renders' and (jsonb_typeof(p_shared -> 'renders') <> 'array'
        or jsonb_array_length(p_shared -> 'renders') > 50))
      or (p_shared ? 'sheets' and (jsonb_typeof(p_shared -> 'sheets') <> 'array'
        or jsonb_array_length(p_shared -> 'sheets') > 100 or p_sheet_set_kind is null)))) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  select * into v_project from public.project p where p.id = p_project and p.tenant_id = v_tenant;
  select * into v_customer from public.customer c
  where c.id = v_project.customer_id and c.tenant_id = v_tenant;
  if not found or v_project.customer_id is null then
    raise exception 'no_client' using errcode = 'P0001';
  end if;

  v_version := private.make_checkpoint(p_project, v_user);

  -- make_checkpoint holds the edit_lock row lock; the holder is read under it.
  select l.holder_app_user_id into v_holder_id from public.edit_lock l where l.project_id = p_project;
  if v_holder_id is not null and v_holder_id <> v_user then
    select coalesce(nullif(btrim(u.name), ''), u.email) into v_holder_name
    from public.app_user u where u.id = v_holder_id;
    select max(o.updated_at) into v_saved_at from public.model_object o where o.project_id = p_project;
    v_holder := jsonb_build_object('name', v_holder_name, 'saved_at', v_saved_at);
  end if;

  v_now := clock_timestamp();

  -- Numbering (09p): still under the edit_lock row lock, so a second send waits here and then sees this one's
  -- number; the unique index is the backstop.
  select coalesce(max(v.version_no), 0) + 1 into v_no
  from public.model_version v where v.project_id = p_project and v.is_sent;
  update public.model_version v
  set is_sent = true, version_no = v_no, sent_to = v_customer.name, sent_at = v_now
  where v.id = v_version;

  -- EZD-719: after Rev 0 the send is the next Rev, still under the edit_lock row lock (issue_permit_set numbers
  -- under the same lock; permit_revision_rev_key is the backstop). Before Rev 0 there is no Rev.
  select max(r.rev_no) + 1 into v_rev from public.permit_revision r where r.project_id = p_project;
  if v_rev is not null then
    insert into public.permit_revision
      (tenant_id, project_id, rev_no, model_version_id, issued_at, issued_by, sent_to)
    values (v_tenant, p_project, v_rev, v_version, v_now, v_user, 'client');
  end if;

  v_expires := v_now + make_interval(days => p_expiry_days);
  v_id := gen_random_uuid();
  v_shared := p_shared;

  -- EZD-1206 (assumptions EZD-1206 Settled "What the send stores", "The 3D layout snapshot per option"): each ticked
  -- option group, from the frozen version's design_option objects in label order, with the exports paths its
  -- snapshots are copied to (the server copies them after this function, before the email). Every option needs both
  -- snapshot files in its upload folder; a group with no option in the frozen version, a group named twice or a
  -- missing file refuses the send. One option_group selection_offer per group (unique per group: a new send renews
  -- it), choices the option ids and no price (zeros: no money). No cost line is read.
  if p_shared is not null and jsonb_typeof(p_shared -> 'optionGroups') = 'array' then
    for v_group in select g from jsonb_array_elements(p_shared -> 'optionGroups') g loop
      if jsonb_typeof(v_group) <> 'object'
        or coalesce(v_group ->> 'groupId', '') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
        or coalesce(v_group ->> 'uploadId', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        or (v_group ? 'specs' and jsonb_typeof(v_group -> 'specs') <> 'object')
        or exists (select 1 from jsonb_array_elements(v_groups) x
          where lower(x ->> 'groupId') = lower(v_group ->> 'groupId')) then
        raise exception 'invalid_input' using errcode = '22023';
      end if;
      select coalesce(jsonb_agg(jsonb_build_object(
          'optionId', e ->> 'id',
          'label', e -> 'data' ->> 'label',
          'name', e -> 'data' ->> 'name',
          'groupName', e -> 'data' ->> 'groupName',
          'spec', case when jsonb_typeof(v_group -> 'specs' -> (e -> 'data' ->> 'label')) = 'string'
              and char_length(v_group -> 'specs' ->> (e -> 'data' ->> 'label')) between 1 and 200
            then v_group -> 'specs' ->> (e -> 'data' ->> 'label') else null end,
          'snapshot', jsonb_build_object(
            'full', v_tenant::text || '/' || p_project::text || '/sent/' || v_id::text || '/option-'
              || (e -> 'data' ->> 'label') || '-1600.jpg',
            'thumb', v_tenant::text || '/' || p_project::text || '/sent/' || v_id::text || '/option-'
              || (e -> 'data' ->> 'label') || '-400.jpg'))
          order by e -> 'data' ->> 'label'), '[]'::jsonb)
      into v_options
      from public.model_version m,
        jsonb_array_elements(case when jsonb_typeof(m.model_json -> 'objects') = 'array'
          then m.model_json -> 'objects' else '[]'::jsonb end) e
      where m.id = v_version and m.tenant_id = v_tenant
        and e ->> 'type' = 'design_option'
        and lower(e -> 'data' ->> 'groupId') = lower(v_group ->> 'groupId')
        and e -> 'data' ->> 'label' in ('A', 'B', 'C');
      if jsonb_array_length(v_options) = 0 then
        raise exception 'invalid_input' using errcode = '22023';
      end if;
      for v_opt in select o from jsonb_array_elements(v_options) o loop
        if not exists (select 1 from storage.objects so
            where so.bucket_id = 'media'
              and so.name = v_tenant::text || '/' || p_project::text || '/option-snapshots/'
                || (v_group ->> 'uploadId') || '/' || (v_opt ->> 'label') || '-1600.jpg')
          or not exists (select 1 from storage.objects so
            where so.bucket_id = 'media'
              and so.name = v_tenant::text || '/' || p_project::text || '/option-snapshots/'
                || (v_group ->> 'uploadId') || '/' || (v_opt ->> 'label') || '-400.jpg') then
          raise exception 'invalid_input' using errcode = '22023';
        end if;
      end loop;
      insert into public.selection_offer as so (tenant_id, project_id, kind, subject_id, choices, price_deltas, offered_by)
      values (v_tenant, p_project, 'option_group', (v_group ->> 'groupId')::uuid,
        (select array_agg((o ->> 'optionId')::uuid order by o ->> 'label') from jsonb_array_elements(v_options) o),
        array_fill(0::numeric, array[jsonb_array_length(v_options)]), v_user)
      on conflict (project_id, kind, subject_id) do update
        set choices = excluded.choices, price_deltas = excluded.price_deltas, status = 'open',
          offered_by = excluded.offered_by, updated_at = now()
      returning so.id into v_offer;
      v_groups := v_groups || jsonb_build_array(jsonb_build_object(
        'groupId', lower(v_group ->> 'groupId'),
        'groupName', v_options -> 0 ->> 'groupName',
        'offerId', v_offer,
        'uploadId', v_group ->> 'uploadId',
        'options', (select jsonb_agg(o - 'groupName' order by o ->> 'label') from jsonb_array_elements(v_options) o)));
    end loop;
    v_shared := jsonb_set(p_shared, '{optionGroups}', v_groups);
  end if;

  insert into public.sent_package
    (id, tenant_id, project_id, model_version_id, kind, recipients, note, token_hash, expires_at, created_by,
     created_at, sheet_set_kind, sheet_set_id, shared)
  values (v_id, v_tenant, p_project, v_version, 'client',
    jsonb_build_array(jsonb_build_object('name', v_customer.name, 'email', v_customer.email)),
    p_note, p_token_hash, v_expires, v_user, v_now, p_sheet_set_kind, p_sheet_set_id, v_shared);


  -- EZD-1215 (assumptions EZD-1208 "A new send must not wipe earlier client choices"): an offer whose frozen choice
  -- keys equal the same offer's in the project's previous client send keeps the client's choice there, copied into a
  -- selection row of this send (not approved: the client may still change it).
  select * into v_prev from public.sent_package s
  where s.project_id = p_project and s.tenant_id = v_tenant and s.kind = 'client' and s.id <> v_id
  order by s.created_at desc, s.id desc
  limit 1;
  if v_prev.id is not null and jsonb_typeof(p_shared -> 'offers') = 'array'
    and jsonb_typeof(v_prev.shared -> 'offers') = 'array' then
    insert into public.selection (tenant_id, project_id, sent_package_id, offer_id, choice)
    select v_tenant, p_project, v_id, s.offer_id, s.choice
    from public.selection s
    join jsonb_array_elements(p_shared -> 'offers') n on n ->> 'offerId' = s.offer_id::text
    join jsonb_array_elements(v_prev.shared -> 'offers') o on o ->> 'offerId' = s.offer_id::text
    where s.sent_package_id = v_prev.id
      and private.offer_choice_keys(n) = private.offer_choice_keys(o)
      and s.choice = any (private.offer_choice_keys(n))
    on conflict (sent_package_id, offer_id) do nothing;
  end if;

  perform private.write_event_log('version.sent', 'project', p_project,
    jsonb_build_object('model_version_id', v_version, 'version_no', v_no, 'rev_no', v_rev,
      'sent_package_id', v_id), p_ip);
  perform private.broadcast_project(p_project, 'version.sent', jsonb_build_object(
    'modelVersionId', v_version,
    'versionNo', v_no,
    'revNo', v_rev,
    'sentAt', v_now));

  select * into v_tenant_row from public.tenant t where t.id = v_tenant;
  select u.email into v_sender_email from public.app_user u where u.id = v_user;

  return jsonb_build_object(
    'sent_package_id', v_id,
    'model_version_id', v_version,
    'version_no', v_no,
    'rev_no', v_rev,
    'expires_at', v_expires,
    'project_name', v_project.name,
    'recipient', jsonb_build_object('name', v_customer.name, 'email', v_customer.email),
    'company', jsonb_build_object(
      'name', v_tenant_row.name,
      'reply_to', nullif(btrim(v_tenant_row.contact ->> 'email'), '')),
    'sender_email', v_sender_email,
    'holder', v_holder,
    -- EZD-1206: the frozen option groups, for the server's snapshot copy before the email and its
    -- design_option.updated events (a sink event: the server emits it, as the objects route does).
    'option_groups', v_groups,
    'tenant_id', v_tenant,
    'sender_id', v_user);
end
$$;


-- create or replace keeps the grants of 20261209031215_send_composer.sql; restated here.
revoke all on function public.send_to_client(uuid, text, text, integer, inet, text, uuid, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.send_to_client(uuid, text, text, integer, inet, text, uuid, jsonb) to authenticated;

-- 2. Storage
create function private.option_snapshot_upload_allowed(p_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_parts text[]; v_membership uuid;
begin
  if p_name is null or p_name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/option-snapshots/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[ABC]-(1600|400)\.jpg$' then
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
  return private.can_see_project(v_parts[2]::uuid)
    and exists (select 1 from public.project p where p.id = v_parts[2]::uuid and p.tenant_id = private.tenant_id());
end $$;
revoke all on function private.option_snapshot_upload_allowed(text) from public, anon, authenticated, service_role;
grant execute on function private.option_snapshot_upload_allowed(text) to authenticated;

create function private.option_snapshot_copy_allowed(p_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_parts text[]; v_membership uuid;
begin
  if p_name is null or p_name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/sent/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/option-[ABC]-(1600|400)\.jpg$' then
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
  -- The member's own client send of this project, made in the last 15 minutes, that carries this option.
  return exists (
    select 1 from public.sent_package s, jsonb_array_elements(case when jsonb_typeof(s.shared -> 'optionGroups') = 'array'
        then s.shared -> 'optionGroups' else '[]'::jsonb end) g,
      jsonb_array_elements(case when jsonb_typeof(g -> 'options') = 'array' then g -> 'options' else '[]'::jsonb end) o
    where s.id = v_parts[4]::uuid and s.tenant_id = private.tenant_id() and s.project_id = v_parts[2]::uuid
      and s.kind = 'client' and s.created_by = private.app_user_id()
      and s.created_at > now() - interval '15 minutes'
      and p_name in (o -> 'snapshot' ->> 'full', o -> 'snapshot' ->> 'thumb'));
end $$;
revoke all on function private.option_snapshot_copy_allowed(text) from public, anon, authenticated, service_role;
grant execute on function private.option_snapshot_copy_allowed(text) to authenticated;

create policy storage_media_option_snapshot_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'media'
    and (select private.storage_request_from_server())
    and private.option_snapshot_upload_allowed(name)
  );

create policy storage_exports_option_snapshot_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'exports'
    and (select private.storage_request_from_server())
    and private.option_snapshot_copy_allowed(name)
  );

-- The signed-out server signs a sent option snapshot only behind a live client link whose send carries it.
create function public.client_option_snapshot_readable(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- Guards a direct API call (B9); inside a Storage request it passes, and the next line checks the header there.
  perform private.require_api_gate();
  return private.storage_request_from_server()
    and p_name is not null
    and array_length(storage.foldername(p_name), 1) = 4
    and (storage.foldername(p_name))[3] = 'sent'
    and p_name ~ '/option-[ABC]-(1600|400)\.jpg$'
    and exists (
      select 1 from public.sent_package s,
        jsonb_array_elements(case when jsonb_typeof(s.shared -> 'optionGroups') = 'array'
          then s.shared -> 'optionGroups' else '[]'::jsonb end) g,
        jsonb_array_elements(case when jsonb_typeof(g -> 'options') = 'array' then g -> 'options' else '[]'::jsonb end) o
      where s.id::text = (storage.foldername(p_name))[4]
        and s.tenant_id::text = (storage.foldername(p_name))[1]
        and s.project_id::text = (storage.foldername(p_name))[2]
        and s.kind = 'client'
        and s.revoked_at is null
        and s.expires_at > now()
        and private.billing_mode(s.tenant_id) <> 'locked'
        and p_name in (o -> 'snapshot' ->> 'full', o -> 'snapshot' ->> 'thumb'));
end
$$;

revoke all on function public.client_option_snapshot_readable(text) from public, anon, authenticated, service_role;
grant execute on function public.client_option_snapshot_readable(text) to anon;

comment on function public.client_option_snapshot_readable(text) is
  'Storage policy check: the path is a sent option snapshot of a live client link and the request is the server''s (EZD-1206)';

create policy storage_exports_client_option_snapshot_select on storage.objects
  for select to anon
  using (bucket_id = 'exports' and public.client_option_snapshot_readable(name));

-- 3. Reads
create function public.design_option_send_status(p_project uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := private.tenant_id();
begin
  perform private.require_api_gate();
  if v_tenant is null or p_project is null or not private.can_see_project(p_project)
    or not exists (select 1 from public.project p where p.id = p_project and p.tenant_id = v_tenant) then
    return null;
  end if;
  -- Per group, the newest client send that carried it (its Version N). Group ids only: no cost, no option data.
  return coalesce((
    select jsonb_agg(jsonb_build_object('groupId', x.group_id, 'versionNo', x.version_no) order by x.group_id)
    from (
      select distinct on (lower(g ->> 'groupId')) lower(g ->> 'groupId') as group_id, m.version_no
      from public.sent_package s
        join public.model_version m on m.id = s.model_version_id and m.tenant_id = s.tenant_id,
        jsonb_array_elements(case when jsonb_typeof(s.shared -> 'optionGroups') = 'array'
          then s.shared -> 'optionGroups' else '[]'::jsonb end) g
      where s.tenant_id = v_tenant and s.project_id = p_project and s.kind = 'client'
      order by lower(g ->> 'groupId'), s.created_at desc, s.id desc
    ) x), '[]'::jsonb);
end
$$;

revoke all on function public.design_option_send_status(uuid) from public, anon, authenticated, service_role;
grant execute on function public.design_option_send_status(uuid) to authenticated;

comment on function public.design_option_send_status(uuid) is
  'S07 Option status pill: per option group, the Version N of the newest client send that carried it (EZD-1206). No cost data';

create function public.client_option_groups(p_token_hash text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.sent_package;
begin
  perform private.require_api_gate();
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    return null;
  end if;
  select * into v_row from public.sent_package s
  where s.token_hash = p_token_hash and s.revoked_at is null and s.expires_at > now()
    and s.kind = 'client'
    and private.billing_mode(s.tenant_id) <> 'locked';
  if not found then
    return null;
  end if;
  -- The fixed field list (Settled "No cost data"): group id, name, the client's choice, and per option its id,
  -- label, name, spec line and snapshot paths. Nothing else of the send or the options leaves here.
  return jsonb_build_object('groups', coalesce((
    select jsonb_agg(jsonb_build_object(
        'groupId', g.value ->> 'groupId',
        'groupName', g.value ->> 'groupName',
        'chosen', (select sel.choice from public.selection sel
          where sel.sent_package_id = v_row.id and sel.offer_id::text = g.value ->> 'offerId'),
        'options', (select coalesce(jsonb_agg(jsonb_build_object(
            'optionId', o ->> 'optionId', 'label', o ->> 'label', 'name', o ->> 'name', 'spec', o ->> 'spec',
            'full', o -> 'snapshot' ->> 'full', 'thumb', o -> 'snapshot' ->> 'thumb') order by o ->> 'label'), '[]'::jsonb)
          from jsonb_array_elements(case when jsonb_typeof(g.value -> 'options') = 'array'
            then g.value -> 'options' else '[]'::jsonb end) o))
      order by g.ordinality)
    from jsonb_array_elements(case when jsonb_typeof(v_row.shared -> 'optionGroups') = 'array'
      then v_row.shared -> 'optionGroups' else '[]'::jsonb end) with ordinality g), '[]'::jsonb));
end
$$;

revoke all on function public.client_option_groups(text) from public, anon, authenticated, service_role;
grant execute on function public.client_option_groups(text) to anon;

comment on function public.client_option_groups(text) is
  'The signed-out client page''s option groups for an active client link: labels, names, spec lines, snapshot paths, the client''s choice (EZD-1206). No cost data';
