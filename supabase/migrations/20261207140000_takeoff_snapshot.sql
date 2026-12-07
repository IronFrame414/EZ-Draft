-- EZD-1611c (AC-EZD-1611c-2, -3; 03c takeoff; 07 takeoff.updated; 09i Takeoff rules; 11 Where each output is
-- produced; 13b R2, R8; vault/build/assumptions/EZD-1611c.md Settled "The takeoff table", "When and how the row is
-- written", "ACT lines"): the takeoff of every sent version, stored once.
--
-- 1. job.kind gains takeoff_snapshot (the newest job_kind_check is 20261129213000_billing_seats.sql).
-- 2. private.defaults_key_type: Settings > Defaults gains act_waste (percent), act_main_spacing and
--    hanger_wire_spacing (lengths), all numbers. Same lists as 20261127110000 plus these three; not per project, so
--    create_project's copy check is unchanged.
-- 3. public.takeoff: one row per sent model_version (unique), the lines the takeoff functions computed on that frozen
--    version with the project's Defaults at that time. No money is stored (quantities only), so nothing escapes
--    MONEY_FIELDS. Members read their own company's rows on projects in scope; no member write policy: the
--    takeoff_snapshot job writes through save_takeoff_snapshot (service_role).
-- 4. A trigger on model_version: when is_sent turns true (a Version N send, a set sent to the client, or any later
--    path that sets it, such as a Rev N issue), one takeoff_snapshot job is queued with the version's id. A working
--    save never sets is_sent, so it queues none.
-- 5. public.save_takeoff_snapshot (service_role only): inserts the row; model_version_id is unique, so a retried job
--    writes nothing more. When, and only when, a row was written, the event_log row takeoff.updated is written in the
--    same transaction with the project, the version and the line count only.

-- 1. The job kind.
alter table public.job
  drop constraint job_kind_check,
  add constraint job_kind_check check (
    kind in ('import', 'export', 'render', 'ai_read', 'thumbnail', 'diff', 'cleanup', 'test', 'notification_email',
      'project_purge', 'field_task_draft', 'reference_convert', 'client_sheet_images', 'billing_seat_sync',
      'takeoff_snapshot')
  );

-- 2. The Defaults keys.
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
      'wire_slack', 'act_waste', 'act_main_spacing', 'hanger_wire_spacing')
      then 'number'
    when p_key in ('ipad_input', 'wall_stud', 'act_min_border', 'drywall_sheet') then 'string'
    when p_key in ('device_height_notes') then 'boolean'
    when p_key in ('detail_scales') then 'array'
    when p_key in ('field_measure_range', 'keyboard_shortcuts', 'light_targets') then 'object'
    else null
  end
$$;
revoke all on function private.defaults_key_type(text) from public, anon, authenticated, service_role;

-- 3. The table.
create table public.takeoff (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  project_id uuid not null,
  model_version_id uuid not null unique references public.model_version (id) on delete cascade,
  lines jsonb not null check (jsonb_typeof(lines) = 'array'),
  computed_at timestamptz not null default now(),
  schema_version integer not null check (schema_version >= 1),
  foreign key (project_id, tenant_id) references public.project (id, tenant_id) on delete cascade
);
create index takeoff_project_idx on public.takeoff (project_id, computed_at desc);
create index takeoff_tenant_idx on public.takeoff (tenant_id);
alter table public.takeoff enable row level security;

-- EZD-006 policy template: tenant from the claim, then project scope.
create policy takeoff_select on public.takeoff for select to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );
create policy takeoff_api_gate on public.takeoff as restrictive for all
  to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));

-- The standard grant (EZD-006 Step 6); with no insert, update or delete policy RLS refuses every member write.
grant select, insert, update, delete on public.takeoff to authenticated;
grant select, insert, update, delete on public.takeoff to service_role;
comment on table public.takeoff is
  'Data model entity: takeoff (03c; EZD-1611c). The quantities of one sent version, computed once at send.';

-- 4. Queue the job when a version is sent.
create function private.queue_takeoff_snapshot()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.is_sent and (tg_op = 'INSERT' or not old.is_sent) then
    insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, run_after)
    values (new.tenant_id, new.project_id, 'takeoff_snapshot',
      jsonb_build_object('modelVersionId', new.id), 'queued', 5, now());
  end if;
  return null;
end
$$;
revoke all on function private.queue_takeoff_snapshot() from public;

create trigger model_version_queue_takeoff
  after insert or update of is_sent on public.model_version
  for each row execute function private.queue_takeoff_snapshot();

-- 5. The job's write.
create function public.save_takeoff_snapshot(
  p_tenant uuid,
  p_project uuid,
  p_version uuid,
  p_lines jsonb,
  p_schema_version integer
)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_no integer;
begin
  if p_tenant is null or p_project is null or p_version is null or p_lines is null
    or jsonb_typeof(p_lines) <> 'array' or p_schema_version is null or p_schema_version < 1 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  select v.version_no into v_no from public.model_version v
  where v.id = p_version and v.tenant_id = p_tenant and v.project_id = p_project and v.is_sent;
  if not found then
    raise exception 'version_not_found' using errcode = 'P0002';
  end if;

  insert into public.takeoff (tenant_id, project_id, model_version_id, lines, schema_version)
  values (p_tenant, p_project, p_version, p_lines, p_schema_version)
  on conflict (model_version_id) do nothing
  returning id into v_id;
  if v_id is null then
    return false;
  end if;

  perform private.write_event_log_as('takeoff.updated', p_tenant, null, 'project', p_project,
    jsonb_build_object('model_version_id', p_version, 'version_no', v_no,
      'line_count', jsonb_array_length(p_lines)), null);
  return true;
end
$$;
revoke all on function public.save_takeoff_snapshot(uuid, uuid, uuid, jsonb, integer)
  from public, anon, authenticated;
grant execute on function public.save_takeoff_snapshot(uuid, uuid, uuid, jsonb, integer) to service_role;
