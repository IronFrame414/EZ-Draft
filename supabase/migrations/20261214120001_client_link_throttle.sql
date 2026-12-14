-- EZD-2101 (security audit 2026-12-11 N1, external audit X14; AC-EZD-2101-1..3; Q-0276;
-- vault/build/assumptions/EZD-2101.md): the client link routes get a per-address count of their own, apart from the
-- error tunnel's, and wrong client emails are counted per link and per address together.
--
-- 1. public.error_tunnel_throttle.scope ('tunnel' or 'client'): the client count's rows live in the same deny-all,
--    tenant-less table (keyed hashes and times only), told apart by this column and by the key's own prefix
--    (app/src/server/errors/client-link-throttle.ts). No new table.
-- 2. public.error_tunnel_take: as 20261027001745, counting and writing scope 'tunnel' only. Still 60 per key per
--    rolling hour (Q-0276).
-- 3. public.client_link_take(key, events), anon only, gated: 600 slots per key per rolling hour, scope 'client'.
-- 4. public.client_link_attempt.ip_key: the address key of a wrong email try (a keyed hash, never an address; null
--    when the request had no address).
-- 5. public.verify_client_email and public.approve_selection_set gain p_ip_key (default null): the five wrong
--    tries per send per hour (03b rule 11) are counted for the caller's address key only, so one address cannot use
--    up the link's five for everyone else; 20 wrong tries per send per hour from all addresses together refuse
--    every address (so changing address does not buy unlimited guesses). Everything else in both is kept word for word (20261129190000,
--    20261211200000). Comment rows (20 per link per hour) are not changed.

alter table public.error_tunnel_throttle
  add column scope text not null default 'tunnel' check (scope in ('tunnel', 'client'));

create index error_tunnel_throttle_scope_key_at_idx on public.error_tunnel_throttle (scope, key_hash, at);

comment on table public.error_tunnel_throttle is
  'Error tunnel events (EZD-143) and client link calls (EZD-2101) per client address key, rolling hour';

create or replace function public.error_tunnel_take(p_ip_key text, p_events integer)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  perform private.require_api_gate();
  if p_ip_key is null or p_ip_key !~ '^[0-9a-f]{64}$' or p_events is null or p_events < 1 then
    raise exception 'invalid_throttle_input' using errcode = '22023';
  end if;

  delete from public.error_tunnel_throttle where at < now() - interval '1 hour';

  -- One take per key at a time, so two envelopes at once cannot both pass the last free slots.
  perform pg_advisory_xact_lock(hashtextextended('error_tunnel_throttle:' || p_ip_key, 0));

  select count(*) into v_count from public.error_tunnel_throttle t
  where t.key_hash = p_ip_key and t.scope = 'tunnel' and t.at > now() - interval '1 hour';
  if v_count + p_events > 60 then
    return false;
  end if;

  insert into public.error_tunnel_throttle (key_hash, scope)
  select p_ip_key, 'tunnel' from generate_series(1, p_events);
  return true;
end
$$;

create function public.client_link_take(p_ip_key text, p_events integer)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  perform private.require_api_gate();
  if p_ip_key is null or p_ip_key !~ '^[0-9a-f]{64}$' or p_events is null or p_events < 1 then
    raise exception 'invalid_throttle_input' using errcode = '22023';
  end if;

  delete from public.error_tunnel_throttle where at < now() - interval '1 hour';

  -- One take per key at a time, so two calls at once cannot both pass the last free slot.
  perform pg_advisory_xact_lock(hashtextextended('client_link_throttle:' || p_ip_key, 0));

  select count(*) into v_count from public.error_tunnel_throttle t
  where t.key_hash = p_ip_key and t.scope = 'client' and t.at > now() - interval '1 hour';
  if v_count + p_events > 600 then
    return false;
  end if;

  insert into public.error_tunnel_throttle (key_hash, scope)
  select p_ip_key, 'client' from generate_series(1, p_events);
  return true;
end
$$;

revoke all on function public.client_link_take(text, integer) from public, anon, authenticated, service_role;
grant execute on function public.client_link_take(text, integer) to anon;

comment on function public.client_link_take(text, integer) is
  'One slot of the client link routes'' per-address count: 600 per key per rolling hour (EZD-2101)';

alter table public.client_link_attempt
  add column ip_key text check (ip_key ~ '^[0-9a-f]{64}$');

create index client_link_attempt_send_ip_idx
  on public.client_link_attempt (sent_package_id, action, ip_key, at desc);

drop function public.verify_client_email(text, text);

create function public.verify_client_email(p_token_hash text, p_email text, p_ip_key text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row public.sent_package;
  v_email text;
  v_name text;
  v_local text;
begin
  perform private.require_api_gate();
  if p_ip_key is not null and p_ip_key !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_throttle_input' using errcode = '22023';
  end if;

  v_row := private.live_client_send(p_token_hash);
  if v_row.id is null then
    return jsonb_build_object('status', 'not_found');
  end if;
  if not exists (select 1 from public.project p where p.id = v_row.project_id and p.tenant_id = v_row.tenant_id) then
    return jsonb_build_object('status', 'not_found');
  end if;

  -- Lock the send's row first, so tries on one send run one at a time: parallel wrong tries cannot all read 4 and
  -- pass the limit, and client.verified is written once (EZD-321: lock before counting).
  perform 1 from public.sent_package s where s.id = v_row.id for update;

  -- 03b rule 11: five attempts per hour; past them the answer is refused with no compare. EZD-2101: counted for
  -- this address key only, so another address's wrong tries do not refuse this one. Twenty wrong tries on the send
  -- from all addresses together refuse everyone, so changing address does not buy more guesses.
  if (
    select count(*) filter (where a.ip_key is not distinct from p_ip_key) >= 5 or count(*) >= 20
    from public.client_link_attempt a
    where a.sent_package_id = v_row.id and a.action = 'verify' and a.at > now() - interval '1 hour'
  ) then
    return jsonb_build_object('status', 'throttled');
  end if;

  if p_email is null or char_length(p_email) > 320 or not private.client_email_matches(v_row, p_email) then
    insert into public.client_link_attempt (tenant_id, project_id, sent_package_id, action, ip_key)
    values (v_row.tenant_id, v_row.project_id, v_row.id, 'verify', p_ip_key);
    return jsonb_build_object('status', 'mismatch');
  end if;

  select lower(btrim(c.email)), c.name into v_email, v_name
  from public.project p
  join public.customer c on c.id = p.customer_id and c.tenant_id = p.tenant_id
  where p.id = v_row.project_id and p.tenant_id = v_row.tenant_id;

  if not exists (
    select 1 from public.event_log e
    where e.tenant_id = v_row.tenant_id and e.action = 'client.verified'
      and e.object_type = 'sent_package' and e.object_id = v_row.id
  ) then
    perform private.write_event_log_as('client.verified', v_row.tenant_id, null, 'sent_package', v_row.id,
      jsonb_build_object('projectId', v_row.project_id, 'sentPackageId', v_row.id), null);
  end if;

  v_local := split_part(v_email, '@', 1);
  return jsonb_build_object(
    'status', 'verified',
    'maskedEmail', left(v_local, 1) || '••••@' || split_part(v_email, '@', 2),
    'name', v_name
  );
end
$$;

revoke all on function public.verify_client_email(text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.verify_client_email(text, text, text) to anon;

comment on function public.verify_client_email(text, text, text) is
  'The client''s email check against the project''s customer before signing (EZD-1210; R24 #32; five wrong per hour per address key, EZD-2101)';

drop function public.approve_selection_set(text, text, text, text, inet, uuid);

create function public.approve_selection_set(p_token_hash text, p_email text, p_printed_name text, p_tz text, p_ip inet, p_set_id uuid, p_ip_key text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if p_ip_key is not null and p_ip_key !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_throttle_input' using errcode = '22023';
  end if;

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

  -- The email again (R24 #32), under the verify limit: five wrong tries per hour per send (03b rule 11), counted
  -- for this address key only (EZD-2101), so another address's wrong tries do not refuse this one. Twenty wrong
  -- tries on the send from all addresses together refuse everyone, so changing address does not buy more guesses.
  if (
    select count(*) filter (where a.ip_key is not distinct from p_ip_key) >= 5 or count(*) >= 20
    from public.client_link_attempt a
    where a.sent_package_id = v_row.id and a.action = 'verify' and a.at > now() - interval '1 hour'
  ) then
    return jsonb_build_object('status', 'throttled');
  end if;
  if p_email is null or char_length(p_email) > 320 or not private.client_email_matches(v_row, p_email) then
    insert into public.client_link_attempt (tenant_id, project_id, sent_package_id, action, ip_key)
    values (v_row.tenant_id, v_row.project_id, v_row.id, 'verify', p_ip_key);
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

  -- EZD-1706: the actor is the client (no app user): the row carries the printed name and the request IP.
  perform private.write_event_log_client('selection.approved', v_row.tenant_id, v_name, 'sent_package', v_row.id,
    jsonb_build_object('projectId', v_row.project_id, 'sentPackageId', v_row.id, 'selectionSetId', v_set.id,
      'modelVersionId', v_row.model_version_id, 'actor', 'client', 'ip', host(p_ip),
      'chosen', coalesce((select jsonb_agg(jsonb_build_object('label', i ->> 'label', 'choice', i ->> 'choice'))
        from jsonb_array_elements(v_items) i where jsonb_typeof(i -> 'choice') = 'string'), '[]'::jsonb),
      'open', coalesce((select jsonb_agg(i ->> 'label')
        from jsonb_array_elements(v_items) i where jsonb_typeof(i -> 'choice') <> 'string'), '[]'::jsonb)),
    p_ip);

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
$function$;

revoke all on function public.approve_selection_set(text, text, text, text, inet, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.approve_selection_set(text, text, text, text, inet, uuid, text) to anon;

comment on function public.approve_selection_set(text, text, text, text, inet, uuid, text) is
  'The client''s signed approval of a live client link (EZD-1211); one per send, email checked again, newest send only';
