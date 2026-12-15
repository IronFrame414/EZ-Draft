-- EZD-2105 (external security audit 2026-12-11 X12; AC-EZD-2105-1..3; vault/build/assumptions/EZD-2105.md): a
-- second sign-up with the same email replaces the open one.
--
-- Before: signup_request answered open_exists and wrote nothing, so anyone could post the form with a prospect's
-- email and a made-up company name, and for 24 hours the real person's own sign-up sent no email; the only link
-- in their inbox made a company with the outsider's name.
--
-- Now: the open row is replaced by the new request's (company name, person name, token hash, address key, terms
-- time, a new id and a new 24 hours) and the answer is 'replaced' with the new row's id, so the caller sends a
-- new link. The old token's hash is in no row, so the old link shows the expired state and makes no company.
-- 'open_exists' is no longer answered.
--
-- Unchanged: an email that can already sign in answers 'unavailable' and writes nothing; the per-address limit
-- is 3 an hour. So that replacing cannot be used to get around that limit, a replaced request still counts
-- against the address that made it: its address key and time are kept as a public.error_tunnel_throttle row with
-- scope 'signup' (that table holds keyed hashes and times only, deny-all; the EZD-2101 convention, no new
-- table), and signup_request counts those rows together with the address's company_signup rows.
--
-- A sign-up whose Finish is running at this moment holds its row; the request then answers 'unavailable' (no
-- email) instead of waiting on it, so the two can never block each other.

alter table public.error_tunnel_throttle drop constraint error_tunnel_throttle_scope_check;
alter table public.error_tunnel_throttle
  add constraint error_tunnel_throttle_scope_check check (scope in ('tunnel', 'client', 'signup'));

comment on table public.error_tunnel_throttle is
  'Error tunnel events (EZD-143), client link calls (EZD-2101) and replaced sign-up requests (EZD-2105) per client address key, rolling hour';

create or replace function public.signup_request(
  p_email text,
  p_company_name text,
  p_person_name text,
  p_token_sha256 text,
  p_ip_key_hash text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_company text := btrim(coalesce(p_company_name, ''));
  v_person text := btrim(coalesce(p_person_name, ''));
  v_old public.company_signup;
  v_replaced boolean := false;
  v_id uuid;
begin
  if char_length(v_email) > 320 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'invalid_email' using errcode = '22023';
  end if;
  if v_company = '' or char_length(v_company) > 100
    or v_person = '' or char_length(v_person) > 100
    or p_token_sha256 is null or p_token_sha256 !~ '^[0-9a-f]{64}$'
    or (p_ip_key_hash is not null and p_ip_key_hash !~ '^[0-9a-f]{64}$')
  then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  -- One request at a time per email and per address, so two at the same moment cannot both pass the counts.
  perform pg_advisory_xact_lock(hashtextextended('company_signup:' || v_email, 0));
  if p_ip_key_hash is not null then
    perform pg_advisory_xact_lock(hashtextextended('company_signup_ip:' || p_ip_key_hash, 0));
    -- This address's requests in the last hour: its rows, and its requests that were replaced since.
    if (
      select count(*) from public.company_signup s
      where s.ip_key_hash = p_ip_key_hash and s.created_at > now() - interval '1 hour'
    ) + (
      select count(*) from public.error_tunnel_throttle t
      where t.key_hash = p_ip_key_hash and t.scope = 'signup' and t.at > now() - interval '1 hour'
    ) >= 3 then
      return jsonb_build_object('status', 'throttled');
    end if;
  end if;

  if private.signup_email_taken(v_email) then
    return jsonb_build_object('status', 'unavailable');
  end if;

  -- Housekeeping: links that stopped working over a week ago, this email's own expired open row, and replaced
  -- requests too old to count.
  delete from public.company_signup s
  where s.consumed_at is null
    and (s.expires_at < now() - interval '7 days' or (s.email = v_email and s.expires_at <= now()));
  delete from public.error_tunnel_throttle t where t.scope = 'signup' and t.at < now() - interval '1 hour';

  -- This email's open sign-up is replaced. A row that Finish holds right now is left alone.
  select * into v_old from public.company_signup s
  where s.email = v_email and s.consumed_at is null
  for update skip locked;
  if found then
    if v_old.ip_key_hash is not null and v_old.created_at > now() - interval '1 hour' then
      insert into public.error_tunnel_throttle (key_hash, scope, at)
      values (v_old.ip_key_hash, 'signup', v_old.created_at);
    end if;
    delete from public.company_signup s where s.id = v_old.id;
    v_replaced := true;
  elsif exists (select 1 from public.company_signup s where s.email = v_email and s.consumed_at is null) then
    return jsonb_build_object('status', 'unavailable');
  end if;

  insert into public.company_signup (email, company_name, person_name, token_sha256, ip_key_hash)
  values (v_email, v_company, v_person, p_token_sha256, p_ip_key_hash)
  returning id into v_id;

  return jsonb_build_object('status', case when v_replaced then 'replaced' else 'created' end, 'signupId', v_id);
end
$$;

revoke all on function public.signup_request(text, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.signup_request(text, text, text, text, text) to service_role;

comment on table public.company_signup is
  'A new company''s sign-up request until its emailed link is used; a second request for the same email replaces the open one (EZD-2105); reached only through signup_request, signup_status, signup_discard and finish_company_signup (EZD-1713)';
