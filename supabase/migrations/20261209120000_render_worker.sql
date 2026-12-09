-- EZD-1104a (AC-EZD-1104a-1 "with a fresh heartbeat a job is claimable by the worker and is not sent to the cloud
-- adapter", AC-EZD-1104a-2 "with a stale heartbeat ... it runs on the cloud stub adapter", AC-EZD-1104a-3 "an
-- abandoned claim is requeued"; R24 #50; S15f Local render worker; 03e render_worker; 13b R14, R18;
-- vault/build/assumptions/EZD-1104a.md Settled rows).
--
-- 1. Settings > Defaults gains render_worker_timeout (minutes, default 2): the heartbeat freshness limit and the
--    worker's claim lease. Same lists as 20261209020000 plus this key.
-- One table per file: 20261209120000 (this, with the Defaults key and render_worker), 120100 render_worker_token,
-- 120200 render_worker_setting, 120300 everything else.
-- 2. public.render_worker (one connected worker per company; key_hash is the sha-256 of the worker's own key and never
--    leaves the server), public.render_worker_token (the one-time token, sha-256, 1 hour, single use) and
--    public.render_worker_setting ("Use local worker first"; no row reads as on). render_worker and
--    render_worker_token: RLS with one deny-all policy (members reach them only through the definer functions below);
--    render_worker_setting: members of the company read it, writes only through set_render_local_first.
-- 3. render.ran_on ('cloud' or 'worker'; null on older rows means cloud).
-- 4. Routing at enqueue (private.render_enqueue): when local first is on and the company's worker is not revoked, is
--    routable (the heartbeat route sets it false for a stub runner in production), lists the render's tier and its
--    heartbeat is within the timeout, the job is queued with run_after = now() + timeout, so the cloud runner's
--    job_claim leaves it alone. The worker claims through public.render_worker_claim, which ignores run_after, does
--    not count an attempt, and leases the job for the timeout; each heartbeat extends it. A job the worker has not
--    claimed by run_after runs on the cloud; a claim whose lease expires is retaken by job_claim ('lease_expired'):
--    the requeue. EZD-009's job_* functions are unchanged.
-- 5. A worker render costs $0.00 and does not draw the allowance (private.render_charge, replaced).
-- 6. The worker's functions (anon, the API gate, the key hash checked in each): render_worker_exchange,
--    render_worker_heartbeat, render_worker_claim, render_worker_complete. The members' functions (authenticated,
--    settings_render_models): render_worker_connect, set_render_local_first, render_worker_summary (dollars only with
--    see_company_costs).

create or replace function private.defaults_key_type(p_key text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_key in ('plan_dimension_rounding', 'detail_dimension_rounding', 'cabinet_autofill_increment',
      'countertop_increment', 'snap_increment', 'wall_thickness', 'wall_drywall_each_side', 'wall_height',
      'wall_exterior_block', 'measurement_tolerance', 'high_confidence_cutoff', 'cabinet_fit_tolerance',
      'reference_change_tolerance', 'leader_snap_tolerance', 'walk_eye_height', 'overhang_standard',
      'overhang_seating_counter', 'overhang_seating_bar', 'overhang_against_wall', 'seating_support_limit',
      'countertop_bracket_spacing', 'countertop_seat_width',
      'fan_blade_clearance', 'load_warning_threshold', 'voltage_drop_warning', 'waste_tile', 'waste_lvp',
      'waste_drywall', 'waste_paint', 'waste_trim', 'waste_countertop', 'pattern_straight', 'pattern_diagonal',
      'pattern_herringbone', 'recently_added_window', 'version_cleanup_age', 'version_cleanup_grace',
      'edit_lock_auto_release', 'share_link_expiry', 'share_link_reminder_lead', 'webhook_retries',
      'device_cache_budget', 'light_cu', 'light_llf', 'paint_coats', 'paint_coverage', 'tile_box_coverage',
      'wire_slack', 'act_waste', 'act_main_spacing', 'hanger_wire_spacing', 'company_rule_spare_spaces',
      'dxf_max_mb', 'dxf_max_entities', 'render_worker_timeout')
      then 'number'
    when p_key in ('ipad_input', 'wall_stud', 'act_min_border', 'drywall_sheet') then 'string'
    when p_key in ('device_height_notes', 'company_rule_c01', 'company_rule_c02', 'company_rule_c03',
      'company_rule_c04', 'company_rule_c05', 'company_rule_c06', 'company_rule_c07', 'company_rule_c08',
      'company_rule_c09', 'company_rule_c10', 'company_rule_dw_disposal_shared') then 'boolean'
    when p_key in ('detail_scales') then 'array'
    when p_key in ('field_measure_range', 'keyboard_shortcuts', 'light_targets') then 'object'
    else null
  end
$$;
revoke all on function private.defaults_key_type(text) from public, anon, authenticated, service_role;

-- 2. Tables.
create table public.render_worker (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  gpu_label text check (gpu_label is null or char_length(gpu_label) between 1 and 80),
  gpu_memory_gb numeric(6, 1) check (gpu_memory_gb is null or (gpu_memory_gb >= 0 and gpu_memory_gb <= 10000)),
  worker_version text check (worker_version is null or worker_version ~ '^[0-9A-Za-z.+-]{1,32}$'),
  runner text check (runner is null or runner ~ '^[a-z][a-z0-9_-]{0,31}$'),
  tiers text[] not null default '{}'
    check (tiers <@ array['fast', 'standard', 'photoreal']::text[]),
  routable boolean not null default false,
  last_heartbeat_at timestamptz,
  last_job_id uuid references public.job (id) on delete set null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create index render_worker_tenant_id_idx on public.render_worker (tenant_id);
create index render_worker_last_job_id_idx on public.render_worker (last_job_id);
-- One worker per company in v1 (Settled "How a key is revoked").
create unique index render_worker_one_active_idx on public.render_worker (tenant_id) where revoked_at is null;

alter table public.render_worker enable row level security;

create policy render_worker_none on public.render_worker
  for all to authenticated
  using (tenant_id = (select private.tenant_id()) and false)
  with check (tenant_id = (select private.tenant_id()) and false);
create policy render_worker_api_gate on public.render_worker as restrictive for all to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));

-- The standard grant; the deny-all policy refuses every member read and write (definer functions only).
grant select, insert, update, delete on public.render_worker to authenticated;
grant select, insert, update, delete on public.render_worker to service_role;

comment on table public.render_worker is 'Data model entity: render_worker (03e; EZD-1104a)';
