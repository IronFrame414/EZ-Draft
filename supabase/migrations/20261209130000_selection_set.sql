-- EZD-1211 (S18 Approve, States "Approved", "New version sent"; 03c selection_set; 12 Acceptance "Client";
-- AC-EZD-1211-1; vault/build/assumptions/EZD-1211.md Settled rows "Approve conditions", "selection_set table",
-- "Freezes and locks the version", "Signature image", "IP and time zone", "selection.approved", "Approved state and
-- confirmation", "Pointer owed by EZD-1211"): the client's approval of a client send.
--
-- 1. public.selection_set: one row per approved client send (sent_package_id unique). It holds the sent version, the
--    send's offers with the choice or null (`items`), the printed name, the verified email, the signature file's path
--    in the exports bucket, the request IP, the device's time zone and the time. Table access as sent_package and
--    selection: default grants, one deny-all policy plus the API gate; only the definer functions below write or read
--    it. selection.selection_set_id now references it.
-- 2. private.selection_set_items(send): the send's frozen offers in order, each with the client's choice (key and
--    label) or null. A one-item finish offer counts as chosen with its one item, as the client page shows it.
-- 3. public.approve_selection_set(token hash, email, printed name, time zone, ip, set id), anon only: the same
--    live-link filters as choose_selection. It refuses a send that is already approved (`locked`), a send that is not
--    the project's newest client send (`superseded`), an email that does not match the project's customer
--    (`mismatch`, counted with the verify tries: five wrong per hour, then `throttled`), a printed name that is not 1
--    to 200 characters after trimming (`invalid`) and a send with offers but no choice (`no_choice`). With a null set
--    id it stops there and answers `ready` with the folder the server writes the signature into (nothing is written).
--    With a set id it writes the selection_set row, sets selection.selection_set_id on the send's rows, writes
--    selection.approved (chosen and open items) and one client_response `approved` notification to the sender plus
--    active members with Send to client, all in one transaction. The sent version row is not touched.
-- 4. choose_selection (newest body, 20261129170000_edge_choice.sql): the lock also reads selection_set.
-- 5. client_page (newest body, 20261209031215_send_composer.sql) adds `approval` and `earlier_approved_at`, and
--    `selections_locked` also reads selection_set.
-- 6. public.project_selection_offers(project), authenticated only: whether the project has a client send, and for
--    each offer of its client sends (the newest send per offer) the label and the client's newest choice or null
--    (S08 Selections list "client chose / open"). No price field.

create table public.selection_set (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  project_id uuid not null,
  sent_package_id uuid not null unique references public.sent_package (id) on delete cascade,
  model_version_id uuid not null references public.model_version (id),
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  printed_name text not null check (char_length(printed_name) between 1 and 200),
  verified_email text not null check (char_length(verified_email) between 1 and 320),
  signature_path text not null check (char_length(signature_path) between 1 and 300),
  ip inet,
  approved_tz text not null check (char_length(approved_tz) between 1 and 64),
  approved_at timestamptz not null default clock_timestamp(),
  foreign key (project_id, tenant_id) references public.project (id, tenant_id) on delete cascade
);

create index selection_set_tenant_id_idx on public.selection_set (tenant_id);
create index selection_set_project_idx on public.selection_set (project_id, approved_at desc);
create index selection_set_model_version_id_idx on public.selection_set (model_version_id);

alter table public.selection_set enable row level security;

create policy selection_set_none on public.selection_set
  for all to authenticated
  using (tenant_id = (select private.tenant_id()) and private.can_see_project(project_id) and false)
  with check (tenant_id = (select private.tenant_id()) and private.can_see_project(project_id) and false);

create policy selection_set_api_gate on public.selection_set as restrictive for all to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));

revoke all on public.selection_set from public, anon, authenticated;
grant select, insert, update, delete on public.selection_set to authenticated;
grant select, insert, update, delete on public.selection_set to service_role;

comment on table public.selection_set is
  'Data model entity: selection_set (03c; EZD-1211). The client''s signed approval of one client send';

alter table public.selection
  add constraint selection_selection_set_id_fkey
  foreign key (selection_set_id) references public.selection_set (id) on delete set null;

create index selection_selection_set_id_idx on public.selection (selection_set_id);

create function private.selection_set_items(p_send public.sent_package)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'offerId', o.value ->> 'offerId',
    'kind', o.value ->> 'kind',
    'label', o.value ->> 'label',
    'choiceKey', c.key,
    'choice', c.label) order by o.ord), '[]'::jsonb)
  from jsonb_array_elements(case when jsonb_typeof(p_send.shared -> 'offers') = 'array'
    then p_send.shared -> 'offers' else '[]'::jsonb end) with ordinality o(value, ord)
  left join lateral (
    select ch ->> 'key' as key, ch ->> 'label' as label
    from jsonb_array_elements(case when jsonb_typeof(o.value -> 'choices') = 'array'
      then o.value -> 'choices' else '[]'::jsonb end) ch
    where ch ->> 'key' = coalesce(
      (select s.choice from public.selection s
        where s.sent_package_id = p_send.id and s.offer_id::text = lower(o.value ->> 'offerId')),
      case when o.value ->> 'kind' = 'finish' and jsonb_typeof(o.value -> 'choices') = 'array'
        and jsonb_array_length(o.value -> 'choices') = 1 then o.value -> 'choices' -> 0 ->> 'key' end)
    limit 1
  ) c on true
$$;

revoke all on function private.selection_set_items(public.sent_package)
  from public, anon, authenticated, service_role;

create function public.approve_selection_set(
  p_token_hash text,
  p_email text,
  p_printed_name text,
  p_tz text,
  p_ip inet,
  p_set_id uuid
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row public.sent_package;
  v_name text := btrim(coalesce(p_printed_name, ''));
  v_tz text;
  v_items jsonb;
  v_email text;
  v_version_no integer;
  v_rev integer;
  v_version text;
  v_set public.selection_set;
  v_user uuid;
begin
  perform private.require_api_gate();

  v_row := private.live_client_send(p_token_hash);
  if v_row.id is null then
    return jsonb_build_object('status', 'not_found');
  end if;
  if not exists (select 1 from public.project p where p.id = v_row.project_id and p.tenant_id = v_row.tenant_id) then
    return jsonb_build_object('status', 'not_found');
  end if;

  -- Lock the send's row first, so two Approves of one send run one at a time (EZD-321: lock before checking).
  perform 1 from public.sent_package s where s.id = v_row.id for update;

  -- One approval per send.
  if exists (select 1 from public.selection_set a where a.sent_package_id = v_row.id) then
    return jsonb_build_object('status', 'locked');
  end if;

  -- S18 States "New version sent: link shows the new version for a new signature": only the project's newest client
  -- send takes an approval.
  if exists (
    select 1 from public.sent_package n
    where n.project_id = v_row.project_id and n.tenant_id = v_row.tenant_id and n.kind = 'client'
      and n.revoked_at is null and n.id <> v_row.id and n.created_at > v_row.created_at
  ) then
    return jsonb_build_object('status', 'superseded');
  end if;

  -- The email again (R24 #32), under the verify limit: five wrong tries per hour per send (03b rule 11).
  if (
    select count(*) from public.client_link_attempt a
    where a.sent_package_id = v_row.id and a.action = 'verify' and a.at > now() - interval '1 hour'
  ) >= 5 then
    return jsonb_build_object('status', 'throttled');
  end if;
  if p_email is null or char_length(p_email) > 320 or not private.client_email_matches(v_row, p_email) then
    insert into public.client_link_attempt (tenant_id, project_id, sent_package_id, action)
    values (v_row.tenant_id, v_row.project_id, v_row.id, 'verify');
    return jsonb_build_object('status', 'mismatch');
  end if;

  if char_length(v_name) < 1 or char_length(v_name) > 200 then
    return jsonb_build_object('status', 'invalid');
  end if;

  -- S18 Decision 1: at least one choice, unless the send offers nothing to choose.
  v_items := private.selection_set_items(v_row);
  if jsonb_array_length(v_items) > 0 and not exists (
    select 1 from jsonb_array_elements(v_items) i where jsonb_typeof(i -> 'choice') = 'string'
  ) then
    return jsonb_build_object('status', 'no_choice');
  end if;

  if p_set_id is null then
    return jsonb_build_object('status', 'ready', 'tenantId', v_row.tenant_id, 'projectId', v_row.project_id);
  end if;

  select lower(btrim(c.email)) into v_email
  from public.project p
  join public.customer c on c.id = p.customer_id and c.tenant_id = p.tenant_id
  where p.id = v_row.project_id and p.tenant_id = v_row.tenant_id;

  v_tz := case when p_tz is not null and char_length(p_tz) between 1 and 64
      and exists (select 1 from pg_catalog.pg_timezone_names z where z.name = p_tz)
    then p_tz else 'America/New_York' end;

  insert into public.selection_set (id, tenant_id, project_id, sent_package_id, model_version_id, items, printed_name,
    verified_email, signature_path, ip, approved_tz)
  values (p_set_id, v_row.tenant_id, v_row.project_id, v_row.id, v_row.model_version_id, v_items, v_name, v_email,
    v_row.tenant_id::text || '/' || v_row.project_id::text || '/approvals/' || p_set_id::text || '.png', p_ip, v_tz)
  returning * into v_set;

  update public.selection s set selection_set_id = v_set.id where s.sent_package_id = v_row.id;

  -- The actor is the client (no app user), so the row's own ip column stays null (write_event_log_as) and the
  -- request IP rides in the details.
  perform private.write_event_log_as('selection.approved', v_row.tenant_id, null, 'sent_package', v_row.id,
    jsonb_build_object('projectId', v_row.project_id, 'sentPackageId', v_row.id, 'selectionSetId', v_set.id,
      'modelVersionId', v_row.model_version_id, 'actor', 'client', 'ip', host(p_ip),
      'chosen', coalesce((select jsonb_agg(jsonb_build_object('label', i ->> 'label', 'choice', i ->> 'choice'))
        from jsonb_array_elements(v_items) i where jsonb_typeof(i -> 'choice') = 'string'), '[]'::jsonb),
      'open', coalesce((select jsonb_agg(i ->> 'label')
        from jsonb_array_elements(v_items) i where jsonb_typeof(i -> 'choice') <> 'string'), '[]'::jsonb)),
    null);

  select m.version_no into v_version_no from public.model_version m
  where m.id = v_row.model_version_id and m.tenant_id = v_row.tenant_id;
  select max(r.rev_no) into v_rev from public.permit_revision r
  where r.model_version_id = v_row.model_version_id and r.project_id = v_row.project_id and r.sent_to = 'client';
  v_version := case when v_rev is not null then 'Rev ' || v_rev::text
    else 'Version ' || coalesce(v_version_no, 0)::text end;

  for v_user in
    select v_row.created_by where v_row.created_by is not null
    union
    select m.user_id from public.membership m
    join public.user_permission up
      on up.membership_id = m.id and up.tenant_id = m.tenant_id
      and up.permission_key = 'send_to_client' and up.granted
    where m.tenant_id = v_row.tenant_id and m.status = 'active'
  loop
    perform private.create_notification(v_row.tenant_id, v_user, 'client_response', v_row.project_id,
      jsonb_build_object('action', 'approved', 'version', v_version),
      '/projects/' || v_row.project_id::text);
  end loop;

  return jsonb_build_object('status', 'approved', 'id', v_set.id, 'signaturePath', v_set.signature_path,
    'approval', jsonb_build_object('printedName', v_set.printed_name, 'approvedAt', v_set.approved_at,
      'tz', v_set.approved_tz, 'items', v_set.items));
end
$$;

revoke all on function public.approve_selection_set(text, text, text, text, inet, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.approve_selection_set(text, text, text, text, inet, uuid) to anon;

comment on function public.approve_selection_set(text, text, text, text, inet, uuid) is
  'The client''s signed approval of a live client link (EZD-1211); one per send, email checked again, newest send only';

create or replace function public.choose_selection(p_token_hash text, p_offer uuid, p_choice text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row public.sent_package;
  v_offer jsonb;
  v_choice jsonb;
  v_version_no integer;
  v_rev integer;
  v_version text;
  v_details jsonb;
  v_sel public.selection;
  v_user uuid;
begin
  perform private.require_api_gate();

  v_row := private.live_client_send(p_token_hash);
  if v_row.id is null then
    return jsonb_build_object('status', 'not_found');
  end if;
  if not exists (select 1 from public.project p where p.id = v_row.project_id and p.tenant_id = v_row.tenant_id) then
    return jsonb_build_object('status', 'not_found');
  end if;

  if p_offer is null or p_choice is null then
    return jsonb_build_object('status', 'invalid');
  end if;
  select o into v_offer
  from jsonb_array_elements(case when jsonb_typeof(v_row.shared -> 'offers') = 'array'
    then v_row.shared -> 'offers' else '[]'::jsonb end) o
  where o ->> 'offerId' = p_offer::text
  limit 1;
  if v_offer is null or jsonb_typeof(v_offer -> 'choices') <> 'array' then
    return jsonb_build_object('status', 'invalid');
  end if;
  select c into v_choice from jsonb_array_elements(v_offer -> 'choices') c where c ->> 'key' = p_choice limit 1;
  if v_choice is null then
    return jsonb_build_object('status', 'invalid');
  end if;

  -- S18b States "locked after S18 approval": an approved send takes no change.
  -- EZD-1211: the approval row is the lock (a send approved on a one-item offer alone has no selection row).
  if exists (select 1 from public.selection_set a where a.sent_package_id = v_row.id) or exists (
    select 1 from public.selection s where s.sent_package_id = v_row.id and s.selection_set_id is not null
  ) then
    return jsonb_build_object('status', 'locked');
  end if;

  insert into public.selection (tenant_id, project_id, sent_package_id, offer_id, choice)
  values (v_row.tenant_id, v_row.project_id, v_row.id, p_offer, p_choice)
  on conflict (sent_package_id, offer_id)
    do update set choice = excluded.choice, chosen_at = clock_timestamp()
  returning * into v_sel;

  v_details := jsonb_build_object('projectId', v_row.project_id, 'sentPackageId', v_row.id, 'offerId', p_offer,
    'kind', v_offer ->> 'kind', 'choice', p_choice);
  if v_offer ->> 'kind' = 'edge_profile' and jsonb_typeof(v_choice -> 'priceDeltaTotal') = 'number' then
    v_details := v_details || jsonb_build_object('priceDeltaTotal', v_choice -> 'priceDeltaTotal');
  end if;
  perform private.write_event_log_as('selection.option_chosen', v_row.tenant_id, null, 'sent_package', v_row.id,
    v_details, null);
  -- EZD-1209 (S04b Events; assumptions EZD-1209 Settled "edge_profile.chosen"): an edge choice is also the edge
  -- profile's event. Then every editor open on the project hears the choice and reads the project's selections again
  -- (Settled "Where the edge choice shows in the editor"); the payload carries ids only, never the price (03 rule 2).
  if v_offer ->> 'kind' = 'edge_profile' then
    perform private.write_event_log_as('edge_profile.chosen', v_row.tenant_id, null, 'sent_package', v_row.id,
      v_details, null);
  end if;
  perform private.broadcast_project(v_row.project_id, 'selection.option_chosen', jsonb_build_object(
    'offerId', p_offer, 'sentPackageId', v_row.id, 'choice', p_choice, 'chosenAt', v_sel.chosen_at));

  select m.version_no into v_version_no from public.model_version m
  where m.id = v_row.model_version_id and m.tenant_id = v_row.tenant_id;
  select max(r.rev_no) into v_rev from public.permit_revision r
  where r.model_version_id = v_row.model_version_id and r.project_id = v_row.project_id and r.sent_to = 'client';
  v_version := case when v_rev is not null then 'Rev ' || v_rev::text
    else 'Version ' || coalesce(v_version_no, 0)::text end;

  for v_user in
    select v_row.created_by where v_row.created_by is not null
    union
    select m.user_id from public.membership m
    join public.user_permission up
      on up.membership_id = m.id and up.tenant_id = m.tenant_id
      and up.permission_key = 'send_to_client' and up.granted
    where m.tenant_id = v_row.tenant_id and m.status = 'active'
  loop
    perform private.create_notification(v_row.tenant_id, v_user, 'client_response', v_row.project_id,
      jsonb_build_object('action', 'chose', 'version', v_version,
        'item', left(coalesce(nullif(v_offer ->> 'label', ''), 'selection'), 100)),
      '/projects/' || v_row.project_id::text);
  end loop;

  return jsonb_build_object('status', 'chosen', 'offerId', v_sel.offer_id, 'choice', v_sel.choice,
    'chosenAt', v_sel.chosen_at);
end
$$;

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
  v_set public.selection_set;
  v_earlier timestamptz;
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

  -- EZD-1211: this send's approval (S18 States "Approved"), and the newest approval of an earlier client send of the
  -- project (S18 States "New version sent ... the earlier approval stays on record").
  select * into v_set from public.selection_set a where a.sent_package_id = v_row.id;
  if v_set.id is not null then
    v_approved := true;
  else
    select max(a.approved_at) into v_earlier
    from public.selection_set a
    join public.sent_package sp on sp.id = a.sent_package_id
    where a.project_id = v_row.project_id and a.tenant_id = v_row.tenant_id and sp.created_at < v_row.created_at;
  end if;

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
    -- EZD-1211: the approval record the page shows (signer, date, chosen and still-open items). No email, IP or
    -- signature path.
    'approval', case when v_set.id is null then null else jsonb_build_object(
      'printedName', v_set.printed_name, 'approvedAt', v_set.approved_at, 'tz', v_set.approved_tz,
      'items', v_set.items) end,
    'earlier_approved_at', v_earlier,
    'edge_tops', v_edge_tops,
    -- EZD-1215: the sheet numbers the composer ticked, in set order (absent before EZD-1215: the whole set).
    'sheets', case when jsonb_typeof(v_row.shared -> 'sheets') = 'array' then v_row.shared -> 'sheets' else null end);
end
$$;

create function public.project_selection_offers(p_project uuid)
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
  if v_tenant is null or p_project is null then
    return null;
  end if;
  if not exists (select 1 from public.project p where p.id = p_project and p.tenant_id = v_tenant)
    or not private.can_see_project(p_project) then
    return null;
  end if;
  return jsonb_build_object(
    'sent', exists (
      select 1 from public.sent_package sp
      where sp.tenant_id = v_tenant and sp.project_id = p_project and sp.kind = 'client'),
    'offers', coalesce((
      select jsonb_agg(jsonb_build_object('offerId', x.offer_id, 'kind', x.kind, 'label', x.label,
        'choice', y.choice, 'chosenAt', y.chosen_at) order by x.sent_at desc, x.ord)
      from (
        select distinct on (lower(o.value ->> 'offerId'))
          lower(o.value ->> 'offerId') as offer_id, o.value ->> 'kind' as kind, o.value ->> 'label' as label,
          sp.created_at as sent_at, o.ord
        from public.sent_package sp
        cross join lateral jsonb_array_elements(case when jsonb_typeof(sp.shared -> 'offers') = 'array'
          then sp.shared -> 'offers' else '[]'::jsonb end) with ordinality o(value, ord)
        where sp.tenant_id = v_tenant and sp.project_id = p_project and sp.kind = 'client'
          and o.value ->> 'offerId' is not null
        order by lower(o.value ->> 'offerId'), sp.created_at desc
      ) x
      left join lateral (
        -- The newest choice for the offer across the project's client sends (as project_selections), by its label on
        -- the send it was made on.
        select coalesce((
            select ch ->> 'label'
            from jsonb_array_elements(case when jsonb_typeof(sp2.shared -> 'offers') = 'array'
              then sp2.shared -> 'offers' else '[]'::jsonb end) o2
            cross join lateral jsonb_array_elements(case when jsonb_typeof(o2 -> 'choices') = 'array'
              then o2 -> 'choices' else '[]'::jsonb end) ch
            where lower(o2 ->> 'offerId') = x.offer_id and ch ->> 'key' = s.choice
            limit 1), s.choice) as choice,
          s.chosen_at
        from public.selection s
        join public.sent_package sp2 on sp2.id = s.sent_package_id and sp2.kind = 'client'
        where s.tenant_id = v_tenant and s.project_id = p_project and s.offer_id::text = x.offer_id
        order by sp2.created_at desc, s.chosen_at desc
        limit 1
      ) y on true), '[]'::jsonb));
end
$$;

revoke all on function public.project_selection_offers(uuid) from public, anon, authenticated, service_role;
grant execute on function public.project_selection_offers(uuid) to authenticated;

comment on function public.project_selection_offers(uuid) is
  'The offers of a project''s client sends with the client''s newest choice or null (EZD-1211; S08 Selections list)';
