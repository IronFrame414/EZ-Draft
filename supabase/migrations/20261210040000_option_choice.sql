-- EZD-1207 (S18 Option card "Selects one option"; S18 Validation "One option per option group"; S18 Events
-- "selection.option_chosen (new)"; AC-EZD-1207-1; vault/build/assumptions/EZD-1207.md Settled rows "Where the choice is
-- stored", "Events", "The EZD-1207 and EZD-1208 rows differ on selection.option_chosen", "The rows differ on whether a
-- new send keeps the client's earlier choices"): the client's choice of an option A/B/C.
--
-- 1. public.choose_selection (anon, keyed by the token's hash) also takes an option group's offer of the send
--    (sent_package.shared.optionGroups, frozen by EZD-1206): the choice is one of that group's option ids. One row per
--    (send, offer): choosing again replaces it. The lock (an approved send takes no change), the project check, the
--    event_log row and the project push stay as they were. The event_log row of an option choice carries the group id,
--    the option id and its label. No notification on any choice (Settled: only approval and comments notify), so the
--    client_response "chose" loop and the version label that fed it are gone.
-- 2. public.client_option_groups also returns each group's offer id, which the page posts its choice with.
-- 3. A new client send keeps the client's option choice of the previous client send for a group whose option ids are
--    the same (the offer row is reused per group, EZD-1206); a group whose options changed starts empty. An after
--    insert trigger on sent_package, so the send function is not restated.

-- 1. The choice.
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
  v_group jsonb;
  v_option jsonb;
  v_details jsonb;
  v_sel public.selection;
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
  if v_offer is not null then
    if jsonb_typeof(v_offer -> 'choices') <> 'array' then
      return jsonb_build_object('status', 'invalid');
    end if;
    select c into v_choice from jsonb_array_elements(v_offer -> 'choices') c where c ->> 'key' = p_choice limit 1;
    if v_choice is null then
      return jsonb_build_object('status', 'invalid');
    end if;
  else
    -- EZD-1207: an option group of the send; the choice is one of its option ids.
    select g into v_group
    from jsonb_array_elements(case when jsonb_typeof(v_row.shared -> 'optionGroups') = 'array'
      then v_row.shared -> 'optionGroups' else '[]'::jsonb end) g
    where g ->> 'offerId' = p_offer::text
    limit 1;
    if v_group is null or jsonb_typeof(v_group -> 'options') <> 'array' then
      return jsonb_build_object('status', 'invalid');
    end if;
    select o into v_option from jsonb_array_elements(v_group -> 'options') o
    where lower(o ->> 'optionId') = lower(p_choice) limit 1;
    if v_option is null then
      return jsonb_build_object('status', 'invalid');
    end if;
    p_choice := v_option ->> 'optionId';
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

  if v_group is not null then
    v_details := jsonb_build_object('projectId', v_row.project_id, 'sentPackageId', v_row.id, 'offerId', p_offer,
      'kind', 'option_group', 'choice', p_choice, 'groupId', v_group ->> 'groupId', 'optionId', p_choice,
      'label', v_option ->> 'label');
  else
    v_details := jsonb_build_object('projectId', v_row.project_id, 'sentPackageId', v_row.id, 'offerId', p_offer,
      'kind', v_offer ->> 'kind', 'choice', p_choice);
    if v_offer ->> 'kind' = 'edge_profile' and jsonb_typeof(v_choice -> 'priceDeltaTotal') = 'number' then
      v_details := v_details || jsonb_build_object('priceDeltaTotal', v_choice -> 'priceDeltaTotal');
    end if;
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

  return jsonb_build_object('status', 'chosen', 'offerId', v_sel.offer_id, 'choice', v_sel.choice,
    'chosenAt', v_sel.chosen_at);
end
$$;

revoke all on function public.choose_selection(text, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.choose_selection(text, uuid, text) to anon;

-- 2. The option groups the page shows, with the offer id the choice is posted with.
create or replace function public.client_option_groups(p_token_hash text)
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
  -- The fixed field list (EZD-1206 Settled "No cost data"): group id, offer id, name, the client's choice, and per
  -- option its id, label, name, spec line and snapshot paths. Nothing else of the send or the options leaves here.
  return jsonb_build_object('groups', coalesce((
    select jsonb_agg(jsonb_build_object(
        'groupId', g.value ->> 'groupId',
        'offerId', g.value ->> 'offerId',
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

-- 3. A new send keeps the earlier option choice of an unchanged group.
create function private.keep_option_choices()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev public.sent_package;
begin
  if new.kind <> 'client' or jsonb_typeof(new.shared -> 'optionGroups') is distinct from 'array' then
    return new;
  end if;
  select * into v_prev from public.sent_package s
  where s.project_id = new.project_id and s.tenant_id = new.tenant_id and s.kind = 'client' and s.id <> new.id
  order by s.created_at desc, s.id desc
  limit 1;
  if v_prev.id is null or jsonb_typeof(v_prev.shared -> 'optionGroups') is distinct from 'array' then
    return new;
  end if;
  insert into public.selection (tenant_id, project_id, sent_package_id, offer_id, choice)
  select new.tenant_id, new.project_id, new.id, s.offer_id, s.choice
  from public.selection s
  join jsonb_array_elements(new.shared -> 'optionGroups') n on n ->> 'offerId' = s.offer_id::text
  join jsonb_array_elements(v_prev.shared -> 'optionGroups') o on o ->> 'offerId' = s.offer_id::text
  where s.sent_package_id = v_prev.id
    and (select array_agg(lower(x ->> 'optionId') order by lower(x ->> 'optionId'))
      from jsonb_array_elements(n -> 'options') x)
      = (select array_agg(lower(x ->> 'optionId') order by lower(x ->> 'optionId'))
      from jsonb_array_elements(o -> 'options') x)
    and exists (select 1 from jsonb_array_elements(n -> 'options') x where x ->> 'optionId' = s.choice)
  on conflict (sent_package_id, offer_id) do nothing;
  return new;
end
$$;

revoke all on function private.keep_option_choices() from public, anon, authenticated, service_role;

create trigger sent_package_keep_option_choices
  after insert on public.sent_package
  for each row execute function private.keep_option_choices();
