-- EZD-1209 (S18b Layout, Controls, Events; S04b Events, States; AC-EZD-1209-1; vault/build/assumptions/EZD-1209.md
-- Settled rows "Where the edge choice shows in the editor", "Cross-section, material line and mini plan",
-- "edge_profile.chosen"): the client's edge choice.
--
-- 1. choose_selection (body of 20261129120000_selection.sql) also writes edge_profile.chosen for an edge offer, and
--    pushes selection.option_chosen on project:<id> (ids only, no price) so open editors read the selections again.
--    The choice is still written only as the selection row: no model object and no selection_offer row changes, so
--    the lock holder's next save keeps it.
-- 2. client_page (body of 20261129120000_selection.sql) adds `edge_tops`: for each frozen edge offer, the top's data
--    from the sent version's model, its catalog material name and the offered profiles' section drawings by key. The
--    page server turns these into the material line, overhang, exposed LF and mini plan (no cost field: the piece
--    data has none, and catalog_item is read for its name only).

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
    'edge_tops', v_edge_tops);
end
$$;

