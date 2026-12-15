-- EZD-2103 (external security audit 2026-12-11 X10; AC-EZD-2103-3; vault/build/assumptions/EZD-2103.md): a daily
-- cap on sign-up emails for the whole site.
--
-- signup_email_day: one row per UTC day with the number of sign-up emails let through that day and the time the
-- day's cap alert was claimed. It holds no email, name or address. tenant_id is never set by signup_email_take: the
-- site's rows have none (the locked RLS audit lets no new table go without the column; the company_signup
-- convention). No API role reads or writes it: RLS on with a deny-all policy and the API gate policy. Read and
-- written only by signup_email_take, service_role only, called from the one server-only secret-key file
-- (app/src/server/auth/admin-auth.ts).
--
-- signup_email_take(p_cap): called after signup_request wrote a row and before its email is sent. Under the cap it
-- counts one email and answers allowed. At the cap it counts nothing and answers not allowed; `alert` is true for
-- exactly one call per day (the caller raises the owner alert then). The cap is the caller's number
-- (SIGNUP_EMAILS_PER_DAY in app/src/server/onboarding/signup.ts).

create table public.signup_email_day (
  day date primary key,
  tenant_id uuid references public.tenant (id) on delete cascade,
  sent integer not null default 0 check (sent >= 0),
  alerted_at timestamptz
);

create index signup_email_day_tenant_id_idx on public.signup_email_day (tenant_id);

alter table public.signup_email_day enable row level security;

create policy signup_email_day_none on public.signup_email_day
  for all to authenticated
  using (tenant_id = (select private.tenant_id()) and false)
  with check (tenant_id = (select private.tenant_id()) and false);

create policy signup_email_day_api_gate on public.signup_email_day as restrictive for all to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));

revoke all on public.signup_email_day from public, anon, authenticated;
grant select, insert, update, delete on public.signup_email_day to authenticated;
grant select, insert, update, delete on public.signup_email_day to service_role;

comment on table public.signup_email_day is
  'Sign-up emails let through per UTC day, for the site-wide daily cap; reached only through signup_email_take (EZD-2103)';

create function public.signup_email_take(p_cap integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_day date := (now() at time zone 'utc')::date;
  v_alert boolean;
begin
  if p_cap is null or p_cap < 1 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  -- Housekeeping: days over a month old.
  delete from public.signup_email_day d where d.day < v_day - 30;

  insert into public.signup_email_day (day) values (v_day) on conflict (day) do nothing;

  -- The row lock makes the count exact: two requests at once cannot both take the last free email.
  update public.signup_email_day d set sent = d.sent + 1 where d.day = v_day and d.sent < p_cap;
  if found then
    return jsonb_build_object('allowed', true, 'alert', false, 'day', v_day);
  end if;

  -- At the cap: the first refused request of the day claims the alert.
  update public.signup_email_day d set alerted_at = now() where d.day = v_day and d.alerted_at is null;
  v_alert := found;
  return jsonb_build_object('allowed', false, 'alert', v_alert, 'day', v_day);
end
$$;

revoke all on function public.signup_email_take(integer) from public, anon, authenticated, service_role;
grant execute on function public.signup_email_take(integer) to service_role;

comment on function public.signup_email_take(integer) is
  'Counts one sign-up email against the site-wide daily cap; not allowed at the cap, alert true once a day (EZD-2103)';
