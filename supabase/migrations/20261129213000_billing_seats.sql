-- EZD-1712 (AC-EZD-1712-1; Q-0220, Q-0237, Q-0794; vault/build/assumptions/EZD-1712.md Settled): the seats meter.
--
-- 1. job.kind gains billing_seat_sync (the newest job_kind_check is 20261128163212_client_sheet_images.sql).
-- 2. private.office_permission_keys(): the switches that make a member an office user (Q-0794): Create projects,
--    Edit model, Issue permit sets, Issue revisions, Send to client and every Settings page switch. Field switches
--    (check off tasks, photo notes, send field measurements, ...) never do, whatever the role is called.
-- 3. private.billing_seat_counts(tenant): active memberships only (a pending invite takes no seat; deactivating
--    frees it). An office user holds any office switch granted in user_permission, the member's effective
--    switches (role plus personal changes, EZD-106/107; current_permissions reads the same rows).
-- 4. public.billing_seats(): the signed-in member's company counts for the meter. applies false for an exempt
--    company (Worth Properties) or one with no billing account (no meter, as no Billing section).
-- 5. Queueing: a change to an active member's office switches, or a membership that becomes or stops being active,
--    queues one billing_seat_sync job for a billed company (none while one is already queued). The job reads the
--    count when it runs and sets the Stripe extra-seat quantity to max(0, office - 5) (Q-0237).
-- 6. public.billing_seat_sync_read(tenant) and public.billing_set_office_seats(tenant, seats): the job's read and
--    write, service_role only. billing_account.office_seats_billed is the office seats Stripe bills (5 included
--    plus the extra quantity).
-- No new table; billing_account keeps its deny-all policies (20261127235711_billing.sql).

alter table public.job
  drop constraint job_kind_check,
  add constraint job_kind_check check (
    kind in ('import', 'export', 'render', 'ai_read', 'thumbnail', 'diff', 'cleanup', 'test', 'notification_email',
      'project_purge', 'field_task_draft', 'reference_convert', 'client_sheet_images', 'billing_seat_sync')
  );

create function private.office_permission_keys()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['create_projects', 'edit_model', 'issue_permit_sets', 'issue_revisions', 'send_to_client',
    'settings_company', 'settings_users', 'settings_title_block', 'settings_sheet_presets', 'settings_defaults',
    'settings_catalog', 'settings_render_models', 'settings_code_edition', 'settings_libraries',
    'settings_system_status']::text[];
$$;

revoke all on function private.office_permission_keys() from public;

create function private.billing_seat_counts(p_tenant uuid, out office integer, out field integer)
language sql
stable
security definer
set search_path = ''
as $$
  select
    count(*) filter (where o.is_office)::integer,
    count(*) filter (where not o.is_office)::integer
  from (
    select exists (
      select 1 from public.user_permission up
      where up.membership_id = m.id and up.granted
        and up.permission_key = any (private.office_permission_keys())
    ) as is_office
    from public.membership m
    where m.tenant_id = p_tenant and m.status = 'active'
  ) o;
$$;

revoke all on function private.billing_seat_counts(uuid) from public;

-- True for a company that is billed: a billing account and not exempt.
create function private.billing_applies(p_tenant uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.billing_account b where b.tenant_id = p_tenant)
    and not exists (select 1 from public.tenant t where t.id = p_tenant and t.billing_exempt);
$$;

revoke all on function private.billing_applies(uuid) from public;

create function public.billing_seats()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_office integer;
  v_field integer;
begin
  perform private.require_api_gate();
  v_tenant := private.tenant_id();
  if v_tenant is null then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  if not private.billing_applies(v_tenant) then
    return jsonb_build_object('applies', false);
  end if;
  select c.office, c.field into v_office, v_field from private.billing_seat_counts(v_tenant) c;
  return jsonb_build_object('applies', true, 'office', v_office, 'field', v_field);
end
$$;

revoke all on function public.billing_seats() from public, anon, authenticated, service_role;
grant execute on function public.billing_seats() to authenticated;

-- One queued billing_seat_sync job per billed company at a time.
create function private.queue_billing_seat_sync(p_tenant uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_tenant is null or not private.billing_applies(p_tenant) then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('billing_seat_sync:' || p_tenant::text, 0));
  if exists (
    select 1 from public.job j
    where j.tenant_id = p_tenant and j.kind = 'billing_seat_sync' and j.status = 'queued'
  ) then
    return;
  end if;
  insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, run_after)
  values (p_tenant, null, 'billing_seat_sync', '{}'::jsonb, 'queued', 5, now());
end
$$;

revoke all on function private.queue_billing_seat_sync(uuid) from public;

-- user_permission, per statement (a member save writes up to 37 rows): each company where an active member's
-- office switch changed. Transition tables need one trigger per event.
create function private.user_permission_seat_sync_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
begin
  for v_tenant in
    select distinct n.tenant_id from new_rows n
    join public.membership m on m.id = n.membership_id and m.status = 'active'
    where n.permission_key = any (private.office_permission_keys()) and n.granted
  loop
    perform private.queue_billing_seat_sync(v_tenant);
  end loop;
  return null;
end
$$;

create function private.user_permission_seat_sync_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
begin
  for v_tenant in
    select distinct n.tenant_id from new_rows n
    join old_rows o on o.membership_id = n.membership_id and o.permission_key = n.permission_key
    join public.membership m on m.id = n.membership_id and m.status = 'active'
    where n.permission_key = any (private.office_permission_keys()) and n.granted is distinct from o.granted
  loop
    perform private.queue_billing_seat_sync(v_tenant);
  end loop;
  return null;
end
$$;

create function private.user_permission_seat_sync_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
begin
  for v_tenant in
    select distinct o.tenant_id from old_rows o
    join public.membership m on m.id = o.membership_id and m.status = 'active'
    where o.permission_key = any (private.office_permission_keys()) and o.granted
  loop
    perform private.queue_billing_seat_sync(v_tenant);
  end loop;
  return null;
end
$$;

revoke all on function private.user_permission_seat_sync_insert() from public;
revoke all on function private.user_permission_seat_sync_update() from public;
revoke all on function private.user_permission_seat_sync_delete() from public;

create trigger user_permission_seat_sync_insert
  after insert on public.user_permission
  referencing new table as new_rows
  for each statement execute function private.user_permission_seat_sync_insert();

create trigger user_permission_seat_sync_update
  after update on public.user_permission
  referencing old table as old_rows new table as new_rows
  for each statement execute function private.user_permission_seat_sync_update();

create trigger user_permission_seat_sync_delete
  after delete on public.user_permission
  referencing old table as old_rows
  for each statement execute function private.user_permission_seat_sync_delete();

-- membership: becoming active (invite accepted, reactivated) or leaving active (deactivated, removed).
create function private.membership_seat_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'active' then
      perform private.queue_billing_seat_sync(new.tenant_id);
    end if;
    return null;
  end if;
  if tg_op = 'DELETE' then
    if old.status = 'active' then
      perform private.queue_billing_seat_sync(old.tenant_id);
    end if;
    return null;
  end if;
  if (old.status = 'active') is distinct from (new.status = 'active') then
    perform private.queue_billing_seat_sync(new.tenant_id);
  end if;
  return null;
end
$$;

revoke all on function private.membership_seat_sync() from public;

create trigger membership_seat_sync
  after insert or delete or update of status on public.membership
  for each row execute function private.membership_seat_sync();

-- The job's read: whether the company is billed, its Stripe subscription, the seats billed now and the office
-- and field counts. Service role only (the job runs with the secret key).
create function public.billing_seat_sync_read(p_tenant uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.billing_account;
  v_office integer;
  v_field integer;
begin
  if p_tenant is null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if not private.billing_applies(p_tenant) then
    return jsonb_build_object('applies', false);
  end if;
  select * into v_row from public.billing_account b where b.tenant_id = p_tenant;
  select c.office, c.field into v_office, v_field from private.billing_seat_counts(p_tenant) c;
  return jsonb_build_object(
    'applies', true,
    'subscription', v_row.stripe_subscription_id,
    'office_seats_billed', v_row.office_seats_billed,
    'office', v_office,
    'field', v_field);
end
$$;

revoke all on function public.billing_seat_sync_read(uuid) from public, anon, authenticated, service_role;
grant execute on function public.billing_seat_sync_read(uuid) to service_role;

create function public.billing_set_office_seats(p_tenant uuid, p_seats integer)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_tenant is null or p_seats is null or p_seats < 0 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if not private.billing_applies(p_tenant) then
    return;
  end if;
  update public.billing_account b set office_seats_billed = p_seats, updated_at = now()
  where b.tenant_id = p_tenant;
end
$$;

revoke all on function public.billing_set_office_seats(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.billing_set_office_seats(uuid, integer) to service_role;
