-- EZD-1713 (AC-EZD-1713-1; Q-0220; Q-0237; vault/build/assumptions/EZD-1713.md Settled "Sign-up against the
-- invite-only hook", "Abuse limits", "Seeding a new company", "Onboarding steps", "Terms"): a new company signs up.
--
-- The before-user-created hook is not changed: an account is still allowed only for an email with an active
-- membership or a valid invite (R24 #14). A sign-up is a company_signup row and an emailed link; pressing Finish
-- on the link's page runs finish_company_signup, which makes the company, its owner and the owner's active
-- membership in one step. After that the existing sign-in lets the email in.
--
-- company_signup: one row per sign-up request. It holds the email and the two names typed on the form, the
-- sha-256 of the link token (never the token), a keyed hash of the caller's address (never the address) and the
-- time the terms were agreed to. tenant_id is null until the link is used, then it is the company the sign-up
-- made (the locked RLS audit lets no new table go without the column). No API role reads or writes it: RLS on
-- with a deny-all policy and the API gate policy (the billing_account convention). Read and written only by
-- signup_request, signup_status, signup_discard and finish_company_signup, all service_role only, called from the one
-- server-only secret-key file (app/src/server/auth/admin-auth.ts).
--
-- Limits (Settled "Abuse limits"): 3 sign-ups an hour per address, 1 open sign-up per email, and the link lasts
-- 24 hours.
--
-- tenant.terms_accepted_at: when the person who signed the company up agreed to the Terms of service (copied from
-- the sign-up row). tenant.onboarding_step: the first unfinished onboarding step ('company', then 'team'); null
-- for a company that finished onboarding or never had one (Worth Properties and every company made before this).

alter table public.tenant
  add column terms_accepted_at timestamptz,
  add column onboarding_step text check (onboarding_step in ('company', 'team'));

comment on column public.tenant.terms_accepted_at is
  'When the person who signed the company up agreed to the Terms of service (EZD-1713)';
comment on column public.tenant.onboarding_step is
  'The first unfinished onboarding step; null when onboarding is finished or never applied (EZD-1713)';

create table public.company_signup (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenant (id) on delete cascade,
  email text not null check (email = lower(email) and length(btrim(email)) > 0 and char_length(email) <= 320),
  company_name text not null check (length(btrim(company_name)) > 0 and char_length(company_name) <= 100),
  person_name text not null check (length(btrim(person_name)) > 0 and char_length(person_name) <= 100),
  token_sha256 text not null unique check (token_sha256 ~ '^[0-9a-f]{64}$'),
  ip_key_hash text check (ip_key_hash ~ '^[0-9a-f]{64}$'),
  terms_accepted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  consumed_at timestamptz,
  -- The company is named exactly when the link has been used.
  check ((tenant_id is null) = (consumed_at is null))
);

-- One open sign-up per email (an expired open row is removed before a new one is written).
create unique index company_signup_open_email_idx on public.company_signup (email) where consumed_at is null;
create index company_signup_ip_created_idx on public.company_signup (ip_key_hash, created_at);
create index company_signup_tenant_id_idx on public.company_signup (tenant_id);

alter table public.company_signup enable row level security;

create policy company_signup_none on public.company_signup
  for all to authenticated
  using (tenant_id = (select private.tenant_id()) and false)
  with check (tenant_id = (select private.tenant_id()) and false);

create policy company_signup_api_gate on public.company_signup as restrictive for all to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));

revoke all on public.company_signup from public, anon, authenticated;
grant select, insert, update, delete on public.company_signup to authenticated;
grant select, insert, update, delete on public.company_signup to service_role;

comment on table public.company_signup is
  'A new company''s sign-up request until its emailed link is used; reached only through signup_request, signup_status, signup_discard and finish_company_signup (EZD-1713)';

-- Whether the email already belongs to someone who can sign in: an active membership or a valid invite (the
-- same rule as the before-user-created hook). Such an email cannot start a second company.
create function private.signup_email_taken(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.app_user u
    join public.membership m on m.user_id = u.id
    where u.email = p_email
      and (m.status = 'active' or private.invite_is_valid(m.status, m.invited_at))
  );
$$;

revoke all on function private.signup_email_taken(text) from public;

-- The sign-up form's write. Returns created (with the row id, for the email's idempotency key) | throttled (3 an
-- hour from this address) | open_exists (this email has a sign-up whose link still works) | unavailable (the
-- email can already sign in). The caller shows the same "check your email" answer for all but throttled, so the
-- form never says whether an email is known.
create function public.signup_request(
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

  -- Housekeeping: links that stopped working over a week ago, and this email's own expired open row.
  delete from public.company_signup s
  where s.consumed_at is null
    and (s.expires_at < now() - interval '7 days' or (s.email = v_email and s.expires_at <= now()));

  if exists (select 1 from public.company_signup s where s.email = v_email and s.consumed_at is null) then
    return jsonb_build_object('status', 'open_exists');
  end if;

  insert into public.company_signup (email, company_name, person_name, token_sha256, ip_key_hash)
  values (v_email, v_company, v_person, p_token_sha256, p_ip_key_hash)
  returning id into v_id;

  return jsonb_build_object('status', 'created', 'signupId', v_id);
end
$$;

revoke all on function public.signup_request(text, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.signup_request(text, text, text, text, text) to service_role;

-- The link page's read (GET changes nothing, so an email scanner that opens the link makes no company).
create function public.signup_status(p_token_sha256 text)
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
  if not found or v_row.consumed_at is not null or v_row.expires_at <= now()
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

-- Takes back a sign-up whose email could not be sent: the row is removed, so the same email can sign up again at
-- once and get a new link (its lost link could never be used). Only a row not yet used is removed. Returns
-- whether a row was removed.
create function public.signup_discard(p_signup_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  delete from public.company_signup s where s.id = p_signup_id and s.consumed_at is null;
  return found;
end
$$;

revoke all on function public.signup_discard(uuid) from public, anon, authenticated, service_role;
grant execute on function public.signup_discard(uuid) to service_role;

-- Makes the company of one sign-up row: the tenant (preset roles come from EZD-101's trigger), the owner's
-- app_user and active Owner membership on All projects, every per-company seed (there is no tenant trigger for
-- them: the locked API gate test allows only role and model_object), and the billing account on its 14-day
-- trial with no card (Q-0237). A database test compares the seeded rows with a company seeded by
-- supabase/seed.sql, so a seed left out here fails.
create function private.create_company(
  p_signup public.company_signup,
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
  v_tenant uuid;
  v_user uuid;
  v_role uuid;
  v_membership uuid;
begin
  insert into public.tenant (name, terms_accepted_at, onboarding_step)
  values (p_signup.company_name, p_signup.terms_accepted_at, 'company')
  returning id into v_tenant;

  -- A person who was in another company before (deactivated there) keeps their one app_user row.
  select u.id into v_user from public.app_user u where u.email = p_signup.email for update;
  if v_user is null then
    insert into public.app_user (name, email, language, role_preset)
    values (p_signup.person_name, p_signup.email, 'en', 'owner')
    returning id into v_user;
  end if;

  select r.id into v_role from public.role r where r.tenant_id = v_tenant and r.preset = 'owner';
  if v_role is null then
    raise exception 'owner_role_missing' using errcode = 'P0001';
  end if;

  insert into public.membership (tenant_id, user_id, status, scope, role_id)
  values (v_tenant, v_user, 'active', 'all', v_role)
  returning id into v_membership;

  perform private.seed_catalog_generic_line(v_tenant);
  perform private.seed_submittal_profile(v_tenant);
  perform private.seed_general_notes(v_tenant);
  perform private.seed_common_loads(v_tenant);

  perform public.billing_start_trial(
    v_tenant, p_customer, p_subscription, coalesce(p_trial_ends_at, now() + interval '14 days'));

  return jsonb_build_object(
    'status', 'created',
    'tenantId', v_tenant,
    'appUserId', v_user,
    'membershipId', v_membership,
    'email', p_signup.email);
end
$$;

revoke all on function private.create_company(public.company_signup, text, text, timestamptz) from public;

-- Finish on the link's page (POST only): the one database step that uses the link. 'refused' changes nothing: an
-- unknown, used or expired link, or an email that can already sign in.
create function public.finish_company_signup(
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
  v_row public.company_signup;
  v_result jsonb;
begin
  if p_token_sha256 is null or p_token_sha256 !~ '^[0-9a-f]{64}$' or p_customer is null then
    return jsonb_build_object('status', 'refused');
  end if;

  select * into v_row from public.company_signup s where s.token_sha256 = p_token_sha256 for update;
  if not found or v_row.consumed_at is not null or v_row.expires_at <= now() then
    return jsonb_build_object('status', 'refused');
  end if;

  perform pg_advisory_xact_lock(hashtextextended('company_signup:' || v_row.email, 0));
  if private.signup_email_taken(v_row.email) then
    return jsonb_build_object('status', 'refused');
  end if;

  v_result := private.create_company(v_row, p_customer, p_subscription, p_trial_ends_at);
  update public.company_signup s
  set consumed_at = now(), tenant_id = (v_result ->> 'tenantId')::uuid
  where s.id = v_row.id;
  return v_result;
end
$$;

revoke all on function public.finish_company_signup(text, text, text, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.finish_company_signup(text, text, text, timestamptz) to service_role;

-- The onboarding page's write: the signed-in member (Company settings switch) finishes one step. 'company' moves
-- to 'team'; 'team' finishes onboarding. A step that is not the company's current one changes nothing, so a
-- repeat is safe. Returns the step now current (null when finished).
create function public.onboarding_advance(p_step text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := private.tenant_id();
  v_membership uuid := nullif(auth.jwt() ->> 'membership_id', '')::uuid;
  v_step text;
begin
  perform private.require_api_gate();
  if v_tenant is null or v_membership is null or not exists (
    select 1
    from public.membership m
    join public.user_permission up on up.membership_id = m.id and up.tenant_id = m.tenant_id
    where m.id = v_membership
      and m.tenant_id = v_tenant
      and m.status = 'active'
      and up.permission_key = 'settings_company'
      and up.granted
  ) then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  if p_step is null or p_step not in ('company', 'team') then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  update public.tenant t
  set onboarding_step = case when p_step = 'company' then 'team' else null end
  where t.id = v_tenant and t.onboarding_step = p_step;

  select t.onboarding_step into v_step from public.tenant t where t.id = v_tenant;
  return jsonb_build_object('step', v_step);
end
$$;

revoke all on function public.onboarding_advance(text) from public, anon, authenticated, service_role;
grant execute on function public.onboarding_advance(text) to authenticated;
