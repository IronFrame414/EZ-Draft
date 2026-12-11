-- EZD-1714 (Q-0372; Q-0237; AC-EZD-1714-1..5; vault/build/assumptions/EZD-1714.md): render credits for paying
-- companies. A company "on credits" has a billing account and is not billing exempt (private.billing_applies); its
-- trial blocks renders. Worth Properties (billing_exempt) and a company with no billing account keep the EZD-1117
-- dollar allowance and are never limited by credits.
--
-- 1. public.render_credit: the append-only credit record. One row per grant, rollover, use, redo, extra and expiry,
--    with the month whose balance it changes, the signed credits, the render it belongs to (no foreign key and no
--    project: the record is the company's and outlives a deleted render or project), its real cost (render.cost_usd, the provider cost, Settled
--    "real cost") and the dollars of an extra. No member reads or writes it (cost is shown only to the operator);
--    no row is ever updated, and a row is deleted only with its company.
-- 2. render.credit_kind / credits / redo_of: what a render will use, decided before it is queued (included: its
--    tier's credits; extra: $1 a credit; free_redo: the one free Redo of an extra). Held credits of queued
--    pending and running included renders count as used when the next render is decided, and the decision is checked
--    again when the render is queued, so two renders cannot spend the last credit; a render decided and never queued
--    holds nothing. Nothing is written to the record until the render finishes; a failed render writes nothing.
-- 3. private.render_credit_settle: the month's grant of 100, last month's unused own credits rolled over once, and
--    the rolled-over credits left unused expired (oldest used first), done lazily under the company's lock.
-- 4. public.render_credit_quote / render_credit_assign: the Generate and Redo reads and the decision. An extra needs
--    p_confirm_extra every time (else render_extra_confirm). A trialing company gets render_trial.
-- 5. Backstops: a render inserted pending by a trialing company is refused (render_trial); a render queued with no
--    decision is decided then (included, or refused render_extra_confirm: an extra is never made unconfirmed).
--    Retry of a failed render is a queue too: an included or undecided render is decided again.
-- 6. At completion (charged_at set), the record row; an extra queues a render_extra_usage job (Stripe metered usage
--    keyed by render id); office users (Q-0794) are notified once at 80% and once at 100% of the month's credits.
-- 7. A company on credits is no longer charged the dollar allowance (credits replace dollars for it).
-- 8. public.render_credit_summary: credits used, carried over and left, held, and extras this month in dollars
--    (extras only with See company costs). Never a provider cost.

-- 1. The record.
create table public.render_credit (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  kind text not null check (kind in ('grant', 'rollover', 'use', 'redo', 'extra', 'expiry')),
  month date not null check (month = date_trunc('month', month)::date),
  credits integer not null,
  render_id uuid,
  cost_usd numeric(10, 4) check (cost_usd is null or cost_usd >= 0),
  extra_usd numeric(10, 2) not null default 0 check (extra_usd >= 0),
  at timestamptz not null default now(),
  constraint render_credit_sign check (
    (kind in ('grant', 'rollover') and credits >= 0)
    or (kind in ('use', 'redo', 'expiry') and credits <= 0)
    or (kind = 'extra' and credits = 0)),
  constraint render_credit_render check ((kind in ('use', 'redo', 'extra')) = (render_id is not null))
);

create index render_credit_tenant_id_idx on public.render_credit (tenant_id, month);
create unique index render_credit_render_idx on public.render_credit (render_id) where render_id is not null;
create unique index render_credit_grant_idx on public.render_credit (tenant_id, month) where kind = 'grant';

alter table public.render_credit enable row level security;

create policy render_credit_none on public.render_credit
  for all to authenticated
  using (tenant_id = (select private.tenant_id()) and false)
  with check (tenant_id = (select private.tenant_id()) and false);

create policy render_credit_api_gate on public.render_credit as restrictive for all to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));

revoke all on public.render_credit from public, anon, authenticated;
grant select, insert, update, delete on public.render_credit to authenticated;
grant select, insert, update, delete on public.render_credit to service_role;

comment on table public.render_credit is
  'Append-only render credit record of a company on credits (Q-0372; EZD-1714): grant, rollover, use, redo, extra, expiry';

-- Append-only: never updated; deleted only when its company is (the cascade from tenant).
create function private.render_credit_append_only()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.tenant t where t.id = old.tenant_id) then
    return old;
  end if;
  raise exception 'render_credit_append_only' using errcode = '42501';
end
$$;
revoke all on function private.render_credit_append_only() from public;

create trigger render_credit_append_only
  before update or delete on public.render_credit
  for each row execute function private.render_credit_append_only();

-- 2. What a render uses.
alter table public.render
  add column credit_kind text check (credit_kind in ('included', 'extra', 'free_redo')),
  add column credits smallint check (credits is null or credits between 0 and 5),
  add column redo_of uuid references public.render (id) on delete set null;

-- One free Redo per extra render. A decision counts only once the render is queued (job_id set): a render decided
-- and never queued (a failed mask or queue step) holds nothing and can be decided again.
create unique index render_free_redo_idx on public.render (redo_of)
  where credit_kind = 'free_redo' and job_id is not null;
create index render_credit_held_idx on public.render (tenant_id)
  where credit_kind = 'included' and charged_at is null and job_id is not null;

-- Q-0372: fast 1, standard 2, photoreal 5 credits; $1 a credit; 100 a month; the $3 cost cap.
create function private.render_tier_credits(p_tier text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_tier when 'fast' then 1 when 'standard' then 2 when 'photoreal' then 5 end;
$$;
revoke all on function private.render_tier_credits(text) from public;

create function private.render_credit_month(p_at timestamptz)
returns date
language sql
stable
set search_path = ''
as $$
  select date_trunc('month', p_at at time zone 'UTC')::date;
$$;
revoke all on function private.render_credit_month(timestamptz) from public;

-- 'none': not limited by credits (exempt, or no billing account); 'trial': renders blocked; 'credits'.
create function private.render_credit_mode(p_tenant uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_tenant is null or not private.billing_applies(p_tenant) then 'none'
    when exists (select 1 from public.billing_account b where b.tenant_id = p_tenant and b.status = 'trialing')
      then 'trial'
    else 'credits'
  end;
$$;
revoke all on function private.render_credit_mode(uuid) from public;

-- 3. Grants, rollover and expiry up to p_at's month. The caller holds the company's credit lock.
create function private.render_credit_settle(p_tenant uuid, p_at timestamptz)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_now date := private.render_credit_month(p_at);
  v_last date;
  v_month date;
  v_prev date;
  v_roll_in integer;
  v_used integer;
  v_left integer;
  v_old_left integer;
begin
  select max(c.month) into v_last from public.render_credit c where c.tenant_id = p_tenant and c.kind = 'grant';
  if v_last is null then
    insert into public.render_credit (tenant_id, kind, month, credits, at) values (p_tenant, 'grant', v_now, 100, p_at);
    return;
  end if;
  v_month := (v_last + interval '1 month')::date;
  while v_month <= v_now loop
    v_prev := (v_month - interval '1 month')::date;
    select
      coalesce(sum(c.credits) filter (where c.kind = 'rollover'), 0),
      -coalesce(sum(c.credits) filter (where c.kind in ('use', 'redo')), 0),
      coalesce(sum(c.credits), 0)
      into v_roll_in, v_used, v_left
    from public.render_credit c where c.tenant_id = p_tenant and c.month = v_prev;
    -- Oldest used first: last month's uses came out of what it carried in; what is left of that expires now.
    v_old_left := greatest(0, least(v_left, v_roll_in - v_used));
    if v_old_left > 0 then
      insert into public.render_credit (tenant_id, kind, month, credits, at)
      values (p_tenant, 'expiry', v_prev, -v_old_left, p_at);
    end if;
    if v_left - v_old_left > 0 then
      insert into public.render_credit (tenant_id, kind, month, credits, at)
      values (p_tenant, 'rollover', v_month, v_left - v_old_left, p_at);
    end if;
    insert into public.render_credit (tenant_id, kind, month, credits, at) values (p_tenant, 'grant', v_month, 100, p_at);
    v_month := (v_month + interval '1 month')::date;
  end loop;
end
$$;
revoke all on function private.render_credit_settle(uuid, timestamptz) from public;

create function private.render_credit_lock(p_tenant uuid)
returns void
language sql
volatile
set search_path = ''
as $$
  select pg_advisory_xact_lock(hashtextextended('render_credit:' || p_tenant::text, 0));
$$;
revoke all on function private.render_credit_lock(uuid) from public;

-- The month's state after settle: credits left (record), held by queued (job_id set) pending and running included
-- renders, and the cost of included renders (finished, plus the price taken at request of those held). A render
-- decided but not queued holds nothing. p_except: a render left out of what is held (the one being queued again by
-- Retry, which still points at its old job).
create function private.render_credit_state(p_tenant uuid, p_at timestamptz, p_except uuid default null)
returns table (left_credits integer, held integer, included_cost numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select coalesce(sum(c.credits), 0)::integer from public.render_credit c
      where c.tenant_id = p_tenant and c.month = private.render_credit_month(p_at)),
    (select coalesce(sum(r.credits), 0)::integer from public.render r
      where r.tenant_id = p_tenant and r.credit_kind = 'included' and r.charged_at is null
        and r.job_id is not null and r.status in ('pending', 'running') and r.id is distinct from p_except),
    (select coalesce(sum(c.cost_usd), 0) from public.render_credit c
      where c.tenant_id = p_tenant and c.month = private.render_credit_month(p_at)
        and c.kind in ('use', 'redo') and c.credits < 0)
    + (select coalesce(sum(r.price_usd), 0) from public.render r
      where r.tenant_id = p_tenant and r.credit_kind = 'included' and r.charged_at is null
        and r.job_id is not null and r.status in ('pending', 'running') and r.id is distinct from p_except);
$$;
revoke all on function private.render_credit_state(uuid, timestamptz, uuid) from public;

-- Included while the credits cover it and included renders have cost under $3 this month; extra otherwise.
create function private.render_credit_pick(p_available integer, p_cost numeric, p_credits integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_available >= p_credits and p_cost < 3 then 'included' else 'extra' end;
$$;
revoke all on function private.render_credit_pick(integer, numeric, integer) from public;

-- The one free Redo of an extra render: same tier, and no queued free redo of it yet.
create function private.render_free_redo_open(p_tenant uuid, p_source uuid, p_tier text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_source is not null
    and exists (select 1 from public.render s
      where s.id = p_source and s.tenant_id = p_tenant and s.credit_kind = 'extra' and s.tier = p_tier)
    and not exists (select 1 from public.render r
      where r.redo_of = p_source and r.credit_kind = 'free_redo' and r.job_id is not null);
$$;
revoke all on function private.render_free_redo_open(uuid, uuid, text) from public;

-- The signed-in member's company, for the credit reads (gate and claims).
create function private.render_credit_caller()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
begin
  perform private.require_api_gate();
  v_tenant := private.tenant_id();
  if v_tenant is null or private.app_user_id() is null
    or nullif(auth.jwt() ->> 'membership_id', '') is null then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  return v_tenant;
end
$$;
revoke all on function private.render_credit_caller() from public;

-- 4a. What p_count renders of p_tier (or a Redo of p_redo_of) would use now. Answers { mode } for 'none' and
-- 'trial'; for 'credits' { mode, tierCredits, left, held, extraCount, extraUsd, freeRedo }.
create function public.render_credit_quote(p_tier text, p_count integer, p_redo_of uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := private.render_credit_caller();
  v_mode text;
  v_credits integer := private.render_tier_credits(p_tier);
  v_state record;
  v_available integer;
  v_cost numeric;
  v_price numeric;
  v_extra integer := 0;
  v_free boolean := false;
  i integer;
begin
  perform private.require_api_gate();  -- also in render_credit_caller; stated here for the EZD-190 backstop
  if v_credits is null or p_count is null or p_count < 1 or p_count > 12 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  v_mode := private.render_credit_mode(v_tenant);
  if v_mode <> 'credits' then
    return jsonb_build_object('mode', v_mode);
  end if;
  perform private.render_credit_lock(v_tenant);
  perform private.render_credit_settle(v_tenant, now());
  select * into v_state from private.render_credit_state(v_tenant, now());
  v_available := v_state.left_credits - v_state.held;
  v_cost := v_state.included_cost;
  select coalesce(t.cost_usd_per_render, 0) into v_price
  from public.render_tier_model t where t.tenant_id = v_tenant and t.tier = p_tier;
  v_price := coalesce(v_price, 0);
  for i in 1..p_count loop
    if i = 1 and private.render_free_redo_open(v_tenant, p_redo_of, p_tier) then
      v_free := true;
    elsif private.render_credit_pick(v_available, v_cost, v_credits) = 'included' then
      v_available := v_available - v_credits;
      v_cost := v_cost + v_price;
    else
      v_extra := v_extra + 1;
    end if;
  end loop;
  return jsonb_build_object(
    'mode', 'credits',
    'tierCredits', v_credits,
    'left', v_state.left_credits,
    'held', v_state.held,
    'extraCount', v_extra,
    'extraUsd', v_extra * v_credits,
    'freeRedo', v_free);
end
$$;
revoke all on function public.render_credit_quote(text, integer, uuid) from public, anon, service_role;
grant execute on function public.render_credit_quote(text, integer, uuid) to authenticated;

-- 4b. Decides each pending, unqueued render of p_renders (the caller's, in a project they can see), in order. Answers
-- { mode: 'none' } (nothing to decide) or { mode: 'credits', extraUsd, renders: [{ id, kind, credits }] }. Raises
-- render_trial (P0001) for a trialing company and render_extra_confirm (P0001, detail: the extra dollars) when a
-- render would be extra and p_confirm_extra is not true; nothing is decided then. A decision holds nothing until the
-- render is queued, so a pending render with no job is decided again (its queue step failed); the queue trigger
-- (5) checks an included or free-redo decision once more when the job is given.
create function public.render_credit_assign(p_renders uuid[], p_confirm_extra boolean, p_redo_of uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := private.render_credit_caller();
  v_mode text;
  v_id uuid;
  v_row public.render;
  v_state record;
  v_available integer;
  v_cost numeric;
  v_free_used boolean := false;
  v_kind text;
  v_credits integer;
  v_extra integer := 0;
  v_out jsonb := '[]'::jsonb;
begin
  perform private.require_api_gate();  -- also in render_credit_caller; stated here for the EZD-190 backstop
  if p_renders is null or cardinality(p_renders) < 1 or cardinality(p_renders) > 4 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  v_mode := private.render_credit_mode(v_tenant);
  if v_mode = 'trial' then
    raise exception 'render_trial' using errcode = 'P0001';
  end if;
  if v_mode <> 'credits' then
    return jsonb_build_object('mode', 'none');
  end if;
  perform private.render_credit_lock(v_tenant);
  perform private.render_credit_settle(v_tenant, now());
  select * into v_state from private.render_credit_state(v_tenant, now());
  v_available := v_state.left_credits - v_state.held;
  v_cost := v_state.included_cost;
  foreach v_id in array p_renders loop
    select * into v_row from public.render r where r.id = v_id and r.tenant_id = v_tenant for update;
    if not found or not private.can_see_project(v_row.project_id) then
      raise exception 'render_not_found' using errcode = 'P0002';
    end if;
    if v_row.status <> 'pending' or v_row.job_id is not null then
      raise exception 'render_already_queued' using errcode = '22023';
    end if;
    v_credits := private.render_tier_credits(v_row.tier);
    if not v_free_used and private.render_free_redo_open(v_tenant, p_redo_of, v_row.tier) then
      v_kind := 'free_redo';
      v_credits := 0;
      v_free_used := true;
    else
      -- The renders of this call are not queued yet, so what the earlier ones took is counted here.
      v_kind := private.render_credit_pick(v_available, v_cost, v_credits);
      if v_kind = 'extra' then
        v_extra := v_extra + v_credits;
      else
        v_available := v_available - v_credits;
        v_cost := v_cost + coalesce(v_row.price_usd, 0);
      end if;
    end if;
    update public.render set credit_kind = v_kind, credits = v_credits, redo_of = p_redo_of where id = v_id;
    v_out := v_out || jsonb_build_object('id', v_id, 'kind', v_kind, 'credits', v_credits);
  end loop;
  if v_extra > 0 and p_confirm_extra is not true then
    raise exception 'render_extra_confirm' using errcode = 'P0001', detail = v_extra::text;
  end if;
  return jsonb_build_object('mode', 'credits', 'extraUsd', v_extra, 'renders', v_out);
end
$$;
revoke all on function public.render_credit_assign(uuid[], boolean, uuid) from public, anon, service_role;
grant execute on function public.render_credit_assign(uuid[], boolean, uuid) to authenticated;

-- 5. Backstops on every path that makes or queues a render. Every render is made by public.request_render (Generate,
-- Render A/B/C, Fix, Regenerate, Redo, and a device render through start_device_render), and every job is given by
-- private.render_enqueue (request_render, queue_render, retry_render); members cannot write public.render. A render
-- worker takes the same job, so it changes no job_id. Retry gives a failed render a new job: its decision is made
-- again here (a failed render held nothing, and the credits may have gone since).
create function private.render_credit_backstop()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mode text;
  v_state record;
  v_credits integer;
begin
  if tg_op = 'INSERT' then
    if new.status = 'pending' and private.render_credit_mode(new.tenant_id) = 'trial' then
      raise exception 'render_trial' using errcode = 'P0001';
    end if;
    return new;
  end if;
  -- Queued (a job given to a pending render: the first, or Retry's new one). With no decision yet the render is
  -- included or refused. An included or free-redo decision was made before the queue and held nothing until now, so it
  -- is checked once more here, under the company's lock: two renders decided against the same credits cannot both be
  -- queued as included. A confirmed extra stays an extra (no new confirm on Retry).
  if new.job_id is not null and new.job_id is distinct from old.job_id and new.status = 'pending'
    and new.ran_on is distinct from 'device'
    and (new.credit_kind is null or new.credit_kind in ('included', 'free_redo')) then
    v_mode := private.render_credit_mode(new.tenant_id);
    if v_mode = 'trial' then
      raise exception 'render_trial' using errcode = 'P0001';
    end if;
    if v_mode = 'credits' then
      perform private.render_credit_lock(new.tenant_id);
      perform private.render_credit_settle(new.tenant_id, now());
      v_credits := private.render_tier_credits(new.tier);
      if new.credit_kind = 'free_redo' then
        -- Retry of a failed free Redo: it is still the one free redo of its extra.
        if old.job_id is not null then
          return new;
        end if;
        if not private.render_free_redo_open(new.tenant_id, new.redo_of, new.tier) then
          raise exception 'render_extra_confirm' using errcode = 'P0001', detail = v_credits::text;
        end if;
        return new;
      end if;
      select * into v_state from private.render_credit_state(new.tenant_id, now(), new.id);
      if private.render_credit_pick(v_state.left_credits - v_state.held, v_state.included_cost, v_credits) <> 'included'
      then
        raise exception 'render_extra_confirm' using errcode = 'P0001', detail = v_credits::text;
      end if;
      new.credit_kind := 'included';
      new.credits := v_credits;
    end if;
  end if;
  return new;
end
$$;
revoke all on function private.render_credit_backstop() from public;

create trigger render_credit_backstop_insert
  before insert on public.render
  for each row execute function private.render_credit_backstop();

create trigger render_credit_backstop_queue
  before update of job_id on public.render
  for each row
  when (new.job_id is not null and new.job_id is distinct from old.job_id)
  execute function private.render_credit_backstop();

-- 6. The record row at completion, the Stripe job of an extra and the 80% / 100% reminders.
alter table public.job
  drop constraint job_kind_check,
  add constraint job_kind_check check (
    kind in ('import', 'export', 'render', 'ai_read', 'thumbnail', 'diff', 'cleanup', 'test', 'notification_email',
      'project_purge', 'field_task_draft', 'reference_convert', 'client_sheet_images', 'billing_seat_sync',
      'takeoff_snapshot', 'site_photo_display', 'render_check', 'translation_draft', 'render_extra_usage')
  );

alter table public.notification
  drop constraint notification_kind_check,
  add constraint notification_kind_check check (kind in (
    'client_response', 'field_conflict', 'field_measurements_received', 'render_finished', 'edit_request',
    'sync_conflict', 'cleanup_due', 'render_allowance_refilled', 'field_pack_issued', 'field_measurement_rejected',
    'render_credits_used'
  ));

alter table public.notification_setting
  drop constraint notification_setting_kind_check,
  add constraint notification_setting_kind_check check (kind in (
    'client_response', 'field_conflict', 'field_measurements_received', 'render_finished', 'edit_request',
    'sync_conflict', 'cleanup_due', 'render_allowance_refilled', 'field_pack_issued', 'field_measurement_rejected',
    'render_credits_used'
  ));

-- As 20261210200000_field_measurement_review.sql, with all eleven kinds.
create or replace function public.save_my_notification_settings(p_settings jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_user uuid;
  v_item jsonb;
  v_seen text[] := '{}';
  v_kinds text[] := array[
    'client_response', 'field_conflict', 'field_measurements_received', 'render_finished', 'edit_request',
    'sync_conflict', 'cleanup_due', 'render_allowance_refilled', 'field_pack_issued', 'field_measurement_rejected',
    'render_credits_used'
  ];
begin
  perform private.require_api_gate();
  v_tenant := private.tenant_id();
  v_user := private.app_user_id();
  if v_tenant is null or v_user is null then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  if p_settings is null or jsonb_typeof(p_settings) <> 'array'
    or jsonb_array_length(p_settings) <> array_length(v_kinds, 1) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  for v_item in select e from jsonb_array_elements(p_settings) as e loop
    if jsonb_typeof(v_item) <> 'object'
      or coalesce(jsonb_typeof(v_item -> 'kind'), '') <> 'string'
      or not ((v_item ->> 'kind') = any (v_kinds))
      or coalesce(jsonb_typeof(v_item -> 'in_app'), '') <> 'boolean'
      or coalesce(jsonb_typeof(v_item -> 'email'), '') <> 'boolean'
      or (v_item ->> 'kind') = any (v_seen)
    then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    v_seen := v_seen || (v_item ->> 'kind');
  end loop;

  insert into public.notification_setting as s (tenant_id, user_id, kind, in_app, email, updated_at)
  select v_tenant, v_user, e ->> 'kind', (e ->> 'in_app')::boolean, (e ->> 'email')::boolean, now()
  from jsonb_array_elements(p_settings) as e
  on conflict (tenant_id, user_id, kind) do update
    set in_app = excluded.in_app, email = excluded.email, updated_at = now()
    where (s.in_app, s.email) is distinct from (excluded.in_app, excluded.email);
end
$$;

revoke all on function public.save_my_notification_settings(jsonb) from public, anon, service_role;
grant execute on function public.save_my_notification_settings(jsonb) to authenticated;

create function private.render_credit_record()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_month date;
  v_kind text;
  v_delta integer := 0;
  v_extra numeric := 0;
  v_total integer;
  v_used integer;
  v_pct integer;
  v_user record;
begin
  perform private.render_credit_lock(new.tenant_id);
  perform private.render_credit_settle(new.tenant_id, now());
  v_month := private.render_credit_month(now());
  if new.credit_kind = 'included' then
    v_kind := case when new.redo_of is not null then 'redo' else 'use' end;
    v_delta := -coalesce(new.credits, 0);
  elsif new.credit_kind = 'extra' then
    v_kind := 'extra';
    v_extra := coalesce(new.credits, 0) * 1.00;
  else
    v_kind := 'redo';
  end if;
  insert into public.render_credit (tenant_id, kind, month, credits, render_id, cost_usd, extra_usd)
  values (new.tenant_id, v_kind, v_month, v_delta, new.id, coalesce(new.cost_usd, 0), v_extra);

  if v_kind = 'extra' and v_extra > 0 then
    insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, run_after)
    values (new.tenant_id, null, 'render_extra_usage', jsonb_build_object('renderId', new.id), 'queued', 5, now());
  end if;

  if v_delta < 0 then
    select
      coalesce(sum(c.credits) filter (where c.kind in ('grant', 'rollover')), 0),
      -coalesce(sum(c.credits) filter (where c.kind in ('use', 'redo')), 0)
      into v_total, v_used
    from public.render_credit c where c.tenant_id = new.tenant_id and c.month = v_month;
    foreach v_pct in array array[80, 100] loop
      if v_total > 0 and (v_used + v_delta) * 100 < v_pct * v_total and v_used * 100 >= v_pct * v_total then
        for v_user in
          select distinct m.user_id
          from public.membership m
          join public.user_permission up on up.membership_id = m.id and up.tenant_id = m.tenant_id
          where m.tenant_id = new.tenant_id and m.status = 'active' and up.granted
            and up.permission_key = any (private.office_permission_keys())
          order by m.user_id
        loop
          perform private.create_notification(new.tenant_id, v_user.user_id, 'render_credits_used', null,
            jsonb_build_object('percent', v_pct::text), '/settings/render-models');
        end loop;
      end if;
    end loop;
  end if;
  return null;
end
$$;
revoke all on function private.render_credit_record() from public;

-- Not "update of charged_at": the charge trigger sets it on a status update, and a column list follows the statement.
create trigger render_credit_record
  after update on public.render
  for each row
  when (old.charged_at is null and new.charged_at is not null and new.credit_kind is not null)
  execute function private.render_credit_record();

-- The render_extra_usage job's read (service_role): the extra dollars of a render and the company's Stripe customer.
create function public.render_extra_usage_read(p_tenant uuid, p_render uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'applies', private.billing_applies(p_tenant),
    'customer', (select b.stripe_customer_id from public.billing_account b where b.tenant_id = p_tenant),
    'extraUsd', (select c.extra_usd from public.render_credit c
      where c.tenant_id = p_tenant and c.render_id = p_render and c.kind = 'extra'));
$$;
revoke all on function public.render_extra_usage_read(uuid, uuid) from public, anon, authenticated;
grant execute on function public.render_extra_usage_read(uuid, uuid) to service_role;

-- 7. As 20261209050000_render_allowance_spend.sql, with a company on credits skipped (credits replace dollars).
create or replace function private.charge_render_allowance(p_tenant_id uuid, p_cost numeric, p_render_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_allow public.render_allowance;
  v_balance numeric;
  v_names text[];
  v_owner record;
begin
  if p_tenant_id is null or p_cost is null or p_cost <= 0 then
    return;
  end if;
  if private.billing_applies(p_tenant_id) then
    return;
  end if;
  select * into v_allow from public.render_allowance a where a.tenant_id = p_tenant_id for update;
  if not found then
    return;
  end if;

  v_balance := v_allow.balance_usd - round(p_cost, 2);
  if v_balance > 0 then
    update public.render_allowance a set balance_usd = v_balance where a.tenant_id = p_tenant_id;
    return;
  end if;

  -- Used up: refilled once by the refill amount (no loop, no hard limit).
  v_balance := v_balance + v_allow.refill_amount_usd;
  update public.render_allowance a
    set balance_usd = v_balance, last_refilled_at = now()
    where a.tenant_id = p_tenant_id;

  select coalesce(array_agg(coalesce(nullif(btrim(u.name), ''), u.email) order by u.id), array[]::text[])
    into v_names
  from public.membership m
  join public.app_user u on u.id = m.user_id
  where m.tenant_id = p_tenant_id and m.status = 'active' and u.role_preset = 'owner';

  perform private.write_event_log_as('render_allowance.refilled', p_tenant_id, null, 'render_allowance',
    p_tenant_id,
    jsonb_build_object(
      'refillUsd', v_allow.refill_amount_usd,
      'balanceUsd', v_balance,
      'reachedUsd', v_allow.balance_usd - round(p_cost, 2),
      'renderId', p_render_id,
      'notified', to_jsonb(v_names)),
    null);

  for v_owner in
    select m.user_id
    from public.membership m
    join public.app_user u on u.id = m.user_id
    where m.tenant_id = p_tenant_id and m.status = 'active' and u.role_preset = 'owner'
    order by m.user_id
  loop
    perform private.create_notification(p_tenant_id, v_owner.user_id, 'render_allowance_refilled', null,
      '{}'::jsonb, '/settings/render-models');
  end loop;
end
$$;
revoke all on function private.charge_render_allowance(uuid, numeric, uuid) from public;

-- 8. The credit lines for the tier picker and Settings > Render models. { mode } for 'none' and 'trial'; for
-- 'credits' { mode, month, granted, carriedOver, used, left, held, extraCount, extraUsd? } (extraUsd only with See
-- company costs: it is what the company pays, 13b R2). No provider cost.
create function public.render_credit_summary()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := private.render_credit_caller();
  v_mode text;
  v_month date := private.render_credit_month(now());
  v_costs boolean;
  v_out jsonb;
  v_held integer;
begin
  perform private.require_api_gate();  -- also in render_credit_caller; stated here for the EZD-190 backstop
  v_mode := private.render_credit_mode(v_tenant);
  if v_mode <> 'credits' then
    return jsonb_build_object('mode', v_mode);
  end if;
  perform private.render_credit_lock(v_tenant);
  perform private.render_credit_settle(v_tenant, now());
  v_costs := exists (
    select 1 from public.user_permission up
    join public.membership m on m.id = up.membership_id and m.tenant_id = up.tenant_id
    where up.membership_id = nullif(auth.jwt() ->> 'membership_id', '')::uuid and up.tenant_id = v_tenant
      and m.status = 'active' and up.permission_key = 'see_company_costs' and up.granted);
  select s.held into v_held from private.render_credit_state(v_tenant, now()) s;
  select jsonb_build_object(
    'mode', 'credits',
    'month', v_month,
    'granted', coalesce(sum(c.credits) filter (where c.kind = 'grant'), 0),
    'carriedOver', coalesce(sum(c.credits) filter (where c.kind = 'rollover'), 0),
    'used', -coalesce(sum(c.credits) filter (where c.kind in ('use', 'redo')), 0),
    'left', coalesce(sum(c.credits), 0),
    'held', v_held,
    'extraCount', coalesce(sum(1) filter (where c.kind = 'extra'), 0))
    || case when v_costs
      then jsonb_build_object('extraUsd', coalesce(sum(c.extra_usd) filter (where c.kind = 'extra'), 0))
      else '{}'::jsonb end
    into v_out
  from public.render_credit c where c.tenant_id = v_tenant and c.month = v_month;
  return v_out;
end
$$;
revoke all on function public.render_credit_summary() from public, anon, service_role;
grant execute on function public.render_credit_summary() to authenticated;
