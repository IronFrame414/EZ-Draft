-- EZD-1215 (S18 Data shown "Client-ready renders ... selection items ... Shared sheets"; S18b Step indicator "m = number
-- of selection groups in this send | Order set by the contractor"; 03c selection_offer kind finish; AC-EZD-1215-1;
-- vault/build/assumptions/EZD-1215.md Settled rows "Where the composer lives", "What is stored on sent_package",
-- "Finish offers", "Money in the send"; assumptions EZD-1208 "A new send must not wipe earlier client choices"): the
-- Send to client composer.
--
-- 1. selection_offer.label: a finish offer's label (typed, 1 to 60 characters). A finish offer has 1 to 4 choices (the
--    company's or this project's catalog items), price_deltas all 0 (finishes carry no price to the client), and its
--    own id as subject_id (it has no model subject). Edge offers keep a null label.
-- 2. sent_package.shared allows only the keys offers, renders and sheets.
-- 3. save_finish_offer and delete_finish_offer (authenticated): Send to client and project scope, no edit lock (a
--    finish offer is not model data). No event: S18 and S04b name none for a finish offer (assumptions EZD-1215).
-- 4. private.offer_choice_keys: a frozen offer's choice keys, sorted (the carry-forward compares them).
-- 5. send_to_client (20261127090000's, same checks and numbering) takes p_shared, the jsonb the server froze from the
--    composer's ticks, stores it on the send, and copies the previous client send's choices for offers whose choice
--    keys did not change.
-- 6. client_page (20261129170000's) adds `sheets`: the ticked sheet numbers in set order, null for a send without
--    the list (the client_sheet_images job then images the whole set, as before).

-- 1. selection_offer.label
alter table public.selection_offer
  add column label text check (label is null or char_length(btrim(label)) between 1 and 60),
  add constraint selection_offer_finish_check check (
    kind <> 'finish' or (label is not null and cardinality(choices) between 1 and 4));

-- 2. sent_package.shared keys
alter table public.sent_package add constraint sent_package_shared_keys_check check (
  shared is null or (shared - array['offers', 'renders', 'sheets']) = '{}'::jsonb);

-- 3. Finish offers
create function public.save_finish_offer(p_project uuid, p_offer uuid, p_label text, p_items uuid[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_user uuid;
  v_label text := btrim(coalesce(p_label, ''));
  v_id uuid;
  v_row public.selection_offer;
begin
  perform private.require_api_gate();
  perform private.require_send_to_client();
  v_tenant := private.tenant_id();
  v_user := private.app_user_id();

  if p_project is null or not private.can_see_project(p_project) then
    raise exception 'project_not_found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.project p where p.id = p_project and p.tenant_id = v_tenant) then
    raise exception 'project_not_found' using errcode = 'P0002';
  end if;
  if char_length(v_label) not between 1 and 60
    or p_items is null or array_position(p_items, null) is not null
    or cardinality(p_items) not between 1 and 4
    or cardinality(array(select distinct c from unnest(p_items) c)) <> cardinality(p_items) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  -- Every item is a live catalog item of the company library or of this project.
  if exists (
    select 1 from unnest(p_items) c
    where not exists (
      select 1 from public.catalog_item ci
      where ci.tenant_id = v_tenant and ci.id = c and ci.deleted_at is null
        and (ci.project_id is null or ci.project_id = p_project))
  ) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  if p_offer is null then
    v_id := gen_random_uuid();
    insert into public.selection_offer (id, tenant_id, project_id, kind, subject_id, choices, price_deltas, status,
      offered_by, label)
    values (v_id, v_tenant, p_project, 'finish', v_id, p_items,
      array_fill(0::numeric(10, 2), array[cardinality(p_items)]), 'open', v_user, v_label)
    returning * into v_row;
  else
    update public.selection_offer o
    set choices = p_items,
        price_deltas = array_fill(0::numeric(10, 2), array[cardinality(p_items)]),
        label = v_label,
        offered_by = v_user
    where o.id = p_offer and o.tenant_id = v_tenant and o.project_id = p_project and o.kind = 'finish'
    returning * into v_row;
    if v_row.id is null then
      raise exception 'offer_not_found' using errcode = 'P0002';
    end if;
  end if;

  return jsonb_build_object('offer', jsonb_build_object(
    'id', v_row.id, 'label', v_row.label, 'choices', to_jsonb(v_row.choices)));
end
$$;

revoke all on function public.save_finish_offer(uuid, uuid, text, uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.save_finish_offer(uuid, uuid, text, uuid[]) to authenticated;

create function public.delete_finish_offer(p_project uuid, p_offer uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
begin
  perform private.require_api_gate();
  perform private.require_send_to_client();
  v_tenant := private.tenant_id();
  if p_project is null or not private.can_see_project(p_project) then
    raise exception 'project_not_found' using errcode = 'P0002';
  end if;
  delete from public.selection_offer o
  where o.id = p_offer and o.tenant_id = v_tenant and o.project_id = p_project and o.kind = 'finish';
  if not found then
    raise exception 'offer_not_found' using errcode = 'P0002';
  end if;
  return true;
end
$$;

revoke all on function public.delete_finish_offer(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.delete_finish_offer(uuid, uuid) to authenticated;

-- 4. A frozen offer's choice keys, sorted.
create function private.offer_choice_keys(p_offer jsonb)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_agg(c ->> 'key' order by c ->> 'key'), array[]::text[])
  from jsonb_array_elements(case when jsonb_typeof(p_offer -> 'choices') = 'array' then p_offer -> 'choices'
    else '[]'::jsonb end) c
$$;

revoke all on function private.offer_choice_keys(jsonb) from public, anon, authenticated, service_role;

-- 5. send_to_client with what the send shares
drop function public.send_to_client(uuid, text, text, integer, inet, text, uuid);

create function public.send_to_client(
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
      or (p_shared - array['offers', 'renders', 'sheets']) <> '{}'::jsonb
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
  insert into public.sent_package
    (tenant_id, project_id, model_version_id, kind, recipients, note, token_hash, expires_at, created_by,
     created_at, sheet_set_kind, sheet_set_id, shared)
  values (v_tenant, p_project, v_version, 'client',
    jsonb_build_array(jsonb_build_object('name', v_customer.name, 'email', v_customer.email)),
    p_note, p_token_hash, v_expires, v_user, v_now, p_sheet_set_kind, p_sheet_set_id, p_shared)
  returning id into v_id;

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
    'holder', v_holder);
end
$$;


revoke all on function public.send_to_client(uuid, text, text, integer, inet, text, uuid, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.send_to_client(uuid, text, text, integer, inet, text, uuid, jsonb) to authenticated;

-- 6. client_page with the ticked sheets
create or replace function public.client_page(p_token_hash text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.sent_package;
  v_tenant public.tenant;
  v_project public.project;
  v_version_no integer;
  v_rev integer;
  v_selections jsonb;
  v_approved boolean;
  v_edge_tops jsonb;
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

  select * into v_tenant from public.tenant t where t.id = v_row.tenant_id;
  select * into v_project from public.project p where p.id = v_row.project_id and p.tenant_id = v_row.tenant_id;
  if not found then
    return null;
  end if;

  select m.version_no into v_version_no from public.model_version m
  where m.id = v_row.model_version_id and m.tenant_id = v_row.tenant_id;

  select max(r.rev_no) into v_rev from public.permit_revision r
  where r.model_version_id = v_row.model_version_id and r.project_id = v_row.project_id and r.sent_to = 'client';

  select coalesce(jsonb_object_agg(s.offer_id::text, s.choice), '{}'::jsonb),
    coalesce(bool_or(s.selection_set_id is not null), false)
  into v_selections, v_approved
  from public.selection s where s.sent_package_id = v_row.id;

  -- EZD-1209: for each frozen edge offer, its top in the sent version's model (the offer's frozen pieceId, else the
  -- live offer's subject), the top's catalog material name, and the section drawing of each offered profile key.
  select coalesce(jsonb_agg(jsonb_build_object(
      'offerId', o.value ->> 'offerId',
      'piece', top.obj -> 'data',
      'material', (select ci.name from public.catalog_item ci
        where ci.tenant_id = v_row.tenant_id
          and ci.id::text = lower(top.obj -> 'data' -> 'attributes' ->> 'materialItemId')),
      'sections', (select coalesce(jsonb_object_agg(ep.key, ep.section_svg), '{}'::jsonb)
        from public.edge_profile ep
        where ep.tenant_id = v_row.tenant_id
          and ep.key in (select c ->> 'key' from jsonb_array_elements(case when jsonb_typeof(o.value -> 'choices') = 'array'
            then o.value -> 'choices' else '[]'::jsonb end) c))
    ) order by o.ordinality), '[]'::jsonb)
  into v_edge_tops
  from jsonb_array_elements(case when jsonb_typeof(v_row.shared -> 'offers') = 'array' then v_row.shared -> 'offers'
      else '[]'::jsonb end) with ordinality o
    cross join lateral (
      select e as obj
      from public.model_version m, jsonb_array_elements(case when jsonb_typeof(m.model_json -> 'objects') = 'array'
        then m.model_json -> 'objects' else '[]'::jsonb end) e
      where m.id = v_row.model_version_id and m.tenant_id = v_row.tenant_id
        and e ->> 'type' = 'countertop_piece'
        and lower(e ->> 'id') = lower(coalesce(o.value ->> 'pieceId', (
          select so.subject_id::text from public.selection_offer so
          where so.tenant_id = v_row.tenant_id and so.project_id = v_row.project_id
            and so.id::text = lower(o.value ->> 'offerId'))))
      limit 1
    ) top
  where o.value ->> 'kind' = 'edge_profile';

  return jsonb_build_object(
    'company', v_tenant.name,
    'company_phone', coalesce(v_tenant.contact ->> 'phone', ''),
    'company_email', coalesce(v_tenant.contact ->> 'email', ''),
    'project_name', v_project.name,
    'project_type', v_project.type,
    'version_no', v_version_no,
    'rev_no', v_rev,
    'sent_at', v_row.created_at,
    'expires_at', v_row.expires_at,
    'shares_sheets', v_row.sheet_set_kind is not null and private.client_sheet_images_queued(v_row),
    'reminder_lead', case
      when (v_tenant.defaults ->> 'share_link_reminder_lead') ~ '^[0-9]{1,3}$'
        then (v_tenant.defaults ->> 'share_link_reminder_lead')::integer
      else 7 end,
    'offers', case when jsonb_typeof(v_row.shared -> 'offers') = 'array' then v_row.shared -> 'offers'
      else '[]'::jsonb end,
    'selections', v_selections,
    'selections_locked', v_approved,
    'edge_tops', v_edge_tops,
    -- EZD-1215: the sheet numbers the composer ticked, in set order (absent before EZD-1215: the whole set).
    'sheets', case when jsonb_typeof(v_row.shared -> 'sheets') = 'array' then v_row.shared -> 'sheets' else null end);
end
$$;
