-- EZD-2165 (external security audit 2026-12-17 X16 and X17, security audit N6; AC-EZD-2165-1, -2;
-- vault/build/assumptions/EZD-2165.md): a daily limit per address on sign-up requests, and up to three open
-- sign-ups per email.
--
-- Before: one address could make 3 requests an hour with no daily limit (72 a day), so two addresses could use up
-- the site's 100 sign-up emails a day (X16, N6). And a request for an email with an open sign-up replaced it
-- (EZD-2105), so a stranger who knew a prospect's email could kill the prospect's link (X17).
--
-- Now:
-- - signup_request answers 'daily_limit' for the 6th request from one address in 24 hours (5 a day), on top of
--   'throttled' for the 4th in an hour. Both are counted the same way, from the address's company_signup rows.
-- - An email keeps up to 3 open sign-ups, each with its own link and names. A 4th request drops the oldest
--   (answer 'replaced'); the others stay as they were. Finish on one drops the others for that email.
-- - A dropped sign-up keeps its row with dropped_at set, so it still counts against the address that made it for
--   both limits (the EZD-2105 rule, which kept such a request for an hour in error_tunnel_throttle; other
--   functions empty that table after an hour, so it cannot hold a day). A dropped row's link is dead: signup_status
--   answers not live and finish_company_signup refuses it. Dropped rows leave with the weekly housekeeping.
--   Sign-up rows no longer go to error_tunnel_throttle; its 'signup' scope stays allowed and unused.
-- - finish_company_signup takes the email's lock before the row's, the same order as signup_request, so the two
--   never wait on each other; signup_request no longer skips a row Finish holds.
-- - signup_email_full(p_cap): whether today's site-wide cap is reached, counting nothing. The form asks it for an
--   email that gets no sign-up email, so at the cap every email gets the same answer.

alter table public.company_signup add column dropped_at timestamptz;

comment on column public.company_signup.dropped_at is
  'When this open sign-up was dropped (a 4th request for the email, or Finish on another one); its link no longer works (EZD-2165)';

-- An open sign-up is neither used nor dropped. An email may have up to three (signup_request keeps the count).
drop index public.company_signup_open_email_idx;
create index company_signup_open_email_idx on public.company_signup (email)
  where consumed_at is null and dropped_at is null;

comment on table public.company_signup is
  'A new company''s sign-up request until its emailed link is used; an email keeps up to three open ones (EZD-2165); reached only through signup_request, signup_status, signup_discard and finish_company_signup (EZD-1713)';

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
  v_open uuid[];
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
    -- This address's requests, open, used or dropped: 5 in 24 hours, 3 in an hour. The day is asked first, so an
    -- address over both is told to come back tomorrow.
    if (
      select count(*) from public.company_signup s
      where s.ip_key_hash = p_ip_key_hash and s.created_at > now() - interval '24 hours'
    ) >= 5 then
      return jsonb_build_object('status', 'daily_limit');
    end if;
    if (
      select count(*) from public.company_signup s
      where s.ip_key_hash = p_ip_key_hash and s.created_at > now() - interval '1 hour'
    ) >= 3 then
      return jsonb_build_object('status', 'throttled');
    end if;
  end if;

  if private.signup_email_taken(v_email) then
    return jsonb_build_object('status', 'unavailable');
  end if;

  -- Housekeeping: links that stopped working over a week ago, and this email's own expired rows.
  delete from public.company_signup s
  where s.consumed_at is null
    and (s.expires_at < now() - interval '7 days' or (s.email = v_email and s.expires_at <= now()));

  -- Up to three open sign-ups per email: with three already open, the oldest is dropped for the new one.
  select coalesce(array_agg(s.id order by s.created_at, s.id), '{}') into v_open
  from public.company_signup s
  where s.email = v_email and s.consumed_at is null and s.dropped_at is null;
  if cardinality(v_open) >= 3 then
    update public.company_signup s set dropped_at = now()
    where s.id = any (v_open[1:cardinality(v_open) - 2]);
    v_replaced := true;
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

-- The link page's read: a dropped sign-up is not live.
create or replace function public.signup_status(p_token_sha256 text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.company_signup;
begin
  if p_token_sha256 is null or p_token_sha256 !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('live', false);
  end if;
  select * into v_row from public.company_signup s where s.token_sha256 = p_token_sha256;
  if not found or v_row.consumed_at is not null or v_row.dropped_at is not null or v_row.expires_at <= now()
    or private.signup_email_taken(v_row.email) then
    return jsonb_build_object('live', false);
  end if;
  return jsonb_build_object(
    'live', true,
    'signupId', v_row.id,
    'companyName', v_row.company_name,
    'personName', v_row.person_name,
    'email', v_row.email);
end
$$;

revoke all on function public.signup_status(text) from public, anon, authenticated, service_role;
grant execute on function public.signup_status(text) to service_role;

-- Takes back a sign-up whose email could not be sent. Only an open row is removed: a dropped one stays, so it
-- keeps counting for its address.
create or replace function public.signup_discard(p_signup_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  delete from public.company_signup s
  where s.id = p_signup_id and s.consumed_at is null and s.dropped_at is null;
  return found;
end
$$;

revoke all on function public.signup_discard(uuid) from public, anon, authenticated, service_role;
grant execute on function public.signup_discard(uuid) to service_role;

-- Finish on the link's page: refuses a dropped sign-up, and drops the email's other open sign-ups once the
-- company is made.
create or replace function public.finish_company_signup(
  p_token_sha256 text,
  p_customer text,
  p_subscription text,
  p_trial_ends_at timestamptz
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_row public.company_signup;
  v_result jsonb;
begin
  if p_token_sha256 is null or p_token_sha256 !~ '^[0-9a-f]{64}$' or p_customer is null then
    return jsonb_build_object('status', 'refused');
  end if;

  -- The email's lock first, then the row's (signup_request's order). The email of a row never changes.
  select s.email into v_email from public.company_signup s where s.token_sha256 = p_token_sha256;
  if not found then
    return jsonb_build_object('status', 'refused');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('company_signup:' || v_email, 0));

  select * into v_row from public.company_signup s where s.token_sha256 = p_token_sha256 for update;
  if not found or v_row.consumed_at is not null or v_row.dropped_at is not null or v_row.expires_at <= now() then
    return jsonb_build_object('status', 'refused');
  end if;

  if private.signup_email_taken(v_row.email) then
    return jsonb_build_object('status', 'refused');
  end if;

  v_result := private.create_company(v_row, p_customer, p_subscription, p_trial_ends_at);
  update public.company_signup s
  set consumed_at = now(), tenant_id = (v_result ->> 'tenantId')::uuid
  where s.id = v_row.id;
  -- The email's other open sign-ups are dropped: their links are dead.
  update public.company_signup s set dropped_at = now()
  where s.email = v_row.email and s.consumed_at is null and s.dropped_at is null;
  return v_result;
end
$$;

revoke all on function public.finish_company_signup(text, text, text, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.finish_company_signup(text, text, text, timestamptz) to service_role;

-- Whether today's site-wide cap on sign-up emails is reached. It counts nothing and changes nothing.
create function public.signup_email_full(p_cap integer)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_cap is null or p_cap < 1 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  return coalesce(
    (select d.sent >= p_cap from public.signup_email_day d where d.day = (now() at time zone 'utc')::date),
    false);
end
$$;

revoke all on function public.signup_email_full(integer) from public, anon, authenticated, service_role;
grant execute on function public.signup_email_full(integer) to service_role;

comment on function public.signup_email_full(integer) is
  'Whether today''s site-wide cap on sign-up emails is reached; counts nothing (EZD-2165)';
