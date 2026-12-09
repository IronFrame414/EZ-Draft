-- EZD-1117 (AC-EZD-1117-1 "Spending past the allowance refills it, notifies the owner, and Generate stays enabled."; R24
-- #18; S08 Render spend, States "Allowance used up: allowance auto-refills and the owner is notified; Generate stays
-- enabled", "Render failed: ... not counted against the allowance", Events emitted "render_allowance.refilled (new),
-- with owner notification", Decisions 1 and 11; 03d render_allowance; 13b R2; vault/build/assumptions/EZD-1117.md
-- Settled "When spend is charged", "Who is "the owner"", "Used this period, per-tier "This period", Refill history").
--
-- 1. render.price_usd: the tier's cost_usd_per_render taken when the render is requested (a BEFORE INSERT trigger, so
--    request_render, retry and the extra images of one answer all get it without touching their code). A row inserted
--    with a price keeps it.
-- 2. render.charged_at: when the render was charged; "This period" counts renders charged after last_refilled_at.
-- 3. The charge, at completion only (the move to Needs review: running -> needs_review, or an extra image inserted
--    already Needs review), in one BEFORE trigger: render.cost_usd = the price taken at request (else the cost the
--    job wrote), charged_at = now(), then private.charge_render_allowance under the allowance row's lock: balance minus
--    the cost; at $0.00 or less the refill amount is added once, last_refilled_at moves, render_allowance.refilled is
--    written to the event log and every active owner (app_user.role_preset 'owner', as server/errors/
--    alert-recipients.ts) is notified through private.create_notification: in-app and email per that person's
--    settings. With no allowance row only render.cost_usd is set. A failed render is never charged (it never reaches
--    Needs review; render_failed_free). Nothing here can refuse a render: there is no spending block.
-- 4. public.render_allowance_summary(): the S15f reads members cannot make themselves (event_log has no member read;
--    render rows are project-scoped): the allowance, spend this period in total and per tier, and the refill history
--    newest first. Needs See company costs (42501 otherwise): every figure is a money field (13b R2).

alter table public.render
  add column price_usd numeric(10, 4) check (price_usd is null or price_usd >= 0),
  add column charged_at timestamptz;

create index render_charged_idx on public.render (tenant_id, charged_at) where charged_at is not null;

create function private.charge_render_allowance(p_tenant_id uuid, p_cost numeric, p_render_id uuid)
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

create function private.render_charge()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' and new.price_usd is null then
    select t.cost_usd_per_render into new.price_usd
    from public.render_tier_model t
    where t.tenant_id = new.tenant_id and t.tier = new.tier;
  end if;
  if new.status = 'needs_review' and new.charged_at is null
    and (tg_op = 'INSERT' or old.status in ('pending', 'running')) then
    if tg_op = 'UPDATE' then
      new.cost_usd := coalesce(new.price_usd, new.cost_usd);
    else
      new.cost_usd := coalesce(new.cost_usd, new.price_usd);
    end if;
    new.charged_at := now();
    perform private.charge_render_allowance(new.tenant_id, coalesce(new.cost_usd, 0), new.id);
  end if;
  return new;
end
$$;
revoke all on function private.render_charge() from public;

create trigger render_charge_insert
  before insert on public.render
  for each row
  execute function private.render_charge();

create trigger render_charge_update
  before update of status on public.render
  for each row
  when (old.status is distinct from new.status)
  execute function private.render_charge();

create function public.render_allowance_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := private.tenant_id();
  v_membership uuid := nullif(auth.jwt() ->> 'membership_id', '')::uuid;
  v_allow public.render_allowance;
  v_since timestamptz;
begin
  perform private.require_api_gate();
  if v_tenant is null or v_membership is null or not exists (
    select 1 from public.user_permission up
    join public.membership m on m.id = up.membership_id and m.tenant_id = up.tenant_id
    where up.membership_id = v_membership and up.tenant_id = v_tenant and m.status = 'active'
      and up.permission_key = 'see_company_costs' and up.granted
  ) then
    raise exception 'permission_denied' using errcode = '42501';
  end if;

  select * into v_allow from public.render_allowance a where a.tenant_id = v_tenant;
  v_since := case when found then v_allow.last_refilled_at else null end;

  return jsonb_build_object(
    'allowance', case when v_since is null then null else jsonb_build_object(
      'amountUsd', v_allow.amount_usd,
      'balanceUsd', v_allow.balance_usd,
      'refillAmountUsd', v_allow.refill_amount_usd,
      'lastRefilledAt', v_allow.last_refilled_at) end,
    'tiers', (
      select coalesce(jsonb_object_agg(t.tier, jsonb_build_object('count', coalesce(s.n, 0),
        'usd', coalesce(s.usd, 0))), '{}'::jsonb)
      from (values ('fast'), ('standard'), ('photoreal')) as t (tier)
      left join (
        select r.tier, count(*) as n, sum(coalesce(r.cost_usd, 0)) as usd
        from public.render r
        where r.tenant_id = v_tenant and v_since is not null and r.charged_at > v_since
        group by r.tier
      ) s on s.tier = t.tier),
    'refills', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'at', e.at,
        'refillUsd', e.details -> 'refillUsd',
        'notified', coalesce(e.details -> 'notified', '[]'::jsonb)) order by e.at desc, e.id desc),
        '[]'::jsonb)
      from (
        select l.id, l.at, l.details
        from public.event_log l
        where l.tenant_id = v_tenant and l.action = 'render_allowance.refilled'
        order by l.at desc, l.id desc
        limit 50
      ) e)
  );
end
$$;
revoke all on function public.render_allowance_summary() from public, anon, service_role;
grant execute on function public.render_allowance_summary() to authenticated;
