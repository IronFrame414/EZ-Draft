-- EZD-1208 (S18 Selections rows; S18b Step indicator; 03c selection_offer, selection; AC-EZD-1208-1;
-- vault/build/assumptions/EZD-1208.md Settled rows "Which offers a send carries", "selection table", "Events and
-- notification"): the client's selection choices.
--
-- 1. sent_package.shared (jsonb, null for a send made before EZD-1215): what the send shares. Its key `offers` is the
--    ordered array of offers frozen at send ({ offerId, kind, label, choices [{ key, label, catalogItemId?, thumbPath?,
--    brand?, finish?, sectionSvg?, priceDeltaTotal? }] }). No cost or sell field, except an edge choice's total.
-- 2. public.selection: one live row per (sent_package_id, offer_id). offer_id is the frozen offer's id (no foreign key:
--    the frozen send outlives edits to the offer, and a composer finish offer may have no selection_offer row).
--    selection_set_id is the approval that locked the row (EZD-1211 adds that table). Table access as sent_package:
--    default grants, one deny-all policy plus the API gate; the client writes only through choose_selection and
--    members read only through project_selections.
-- 3. notification_params_check: client_response gains the action `chose` (with the chosen item's label).
-- 4. public.choose_selection(token hash, offer, choice), anon only: the same live-link filters as client_page; the
--    offer and choice key must be in the send's frozen offers; refused once a row of the send is approved; replaces
--    the send's earlier choice for that offer. Writes selection.option_chosen and one client_response notification to
--    the sender plus active members with Send to client (create_notification drops those out of project scope).
-- 5. client_page (newest body, 20261128163212_client_sheet_images.sql) adds `offers` and this send's `selections`.
-- 6. public.project_selections(project), authenticated only: for each offer, the newest selection row across the
--    project's client sends (tenant and project scope; the route checks View projects). No price field.

alter table public.sent_package add column shared jsonb check (shared is null or jsonb_typeof(shared) = 'object');

create table public.selection (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  project_id uuid not null,
  sent_package_id uuid not null references public.sent_package (id) on delete cascade,
  offer_id uuid not null,
  choice text not null check (char_length(choice) between 1 and 100),
  chosen_at timestamptz not null default clock_timestamp(),
  selection_set_id uuid,
  foreign key (project_id, tenant_id) references public.project (id, tenant_id) on delete cascade,
  unique (sent_package_id, offer_id)
);

create index selection_tenant_id_idx on public.selection (tenant_id);
create index selection_project_idx on public.selection (project_id, chosen_at desc);

alter table public.selection enable row level security;

create policy selection_none on public.selection
  for all to authenticated
  using (tenant_id = (select private.tenant_id()) and private.can_see_project(project_id) and false)
  with check (tenant_id = (select private.tenant_id()) and private.can_see_project(project_id) and false);

create policy selection_api_gate on public.selection as restrictive for all to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));

revoke all on public.selection from public, anon, authenticated;
grant select, insert, update, delete on public.selection to authenticated;
grant select, insert, update, delete on public.selection to service_role;

comment on table public.selection is 'Data model entity: selection (03c; EZD-1208). The client''s choice per offer per send';

alter table public.notification drop constraint notification_params_check;
alter table public.notification add constraint notification_params_check check (
  case kind
    when 'edit_request' then coalesce(jsonb_typeof(payload -> 'name') = 'string', false)
    when 'client_response' then coalesce(payload ->> 'action' in ('approved', 'commented', 'chose'), false)
      and coalesce(jsonb_typeof(payload -> 'version') = 'string', false)
      and (payload ->> 'action' <> 'chose' or coalesce(jsonb_typeof(payload -> 'item') = 'string', false))
    else true
  end
);

-- The live client send of a token hash (not revoked, not expired, company not locked), or null.
create function private.live_client_send(p_token_hash text)
returns public.sent_package
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.sent_package;
begin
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
  return v_row;
end
$$;

revoke all on function private.live_client_send(text) from public, anon, authenticated, service_role;

create function public.choose_selection(p_token_hash text, p_offer uuid, p_choice text)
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
  if exists (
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

revoke all on function public.choose_selection(text, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.choose_selection(text, uuid, text) to anon;

comment on function public.choose_selection(text, uuid, text) is
  'The client''s choice for one offer of a live client link (EZD-1208); replaces the earlier choice, refused after approval';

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
    'selections_locked', v_approved);
end
$$;

create function public.project_selections(p_project uuid)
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
  return coalesce((
    select jsonb_agg(jsonb_build_object('offerId', x.offer_id, 'choice', x.choice, 'chosenAt', x.chosen_at,
      'sentPackageId', x.sent_package_id) order by x.chosen_at desc)
    from (
      select distinct on (s.offer_id) s.offer_id, s.choice, s.chosen_at, s.sent_package_id
      from public.selection s
      join public.sent_package sp on sp.id = s.sent_package_id and sp.kind = 'client'
      where s.tenant_id = v_tenant and s.project_id = p_project
      order by s.offer_id, sp.created_at desc, s.chosen_at desc
    ) x), '[]'::jsonb);
end
$$;

revoke all on function public.project_selections(uuid) from public, anon, authenticated, service_role;
grant execute on function public.project_selections(uuid) to authenticated;

comment on function public.project_selections(uuid) is
  'For each offer, the newest client selection across the project''s client sends (EZD-1208). No price field';
