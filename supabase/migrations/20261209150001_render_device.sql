-- EZD-1105 (AC-EZD-1105-1 "... saves a render record at cost 0"; 13b R30 "A browser path-traced image is saved as a
-- Photoreal render at cost $0 that needs review."; vault/build/assumptions/EZD-1105.md Settled "Saving the result":
-- "POST /api/projects/[id]/renders/device (needs Run photoreal renders) creates the render row server side: tier
-- photoreal, cost_usd 0.00, status running, inputs.source 'device', and EZD-1115's visible_object_ids. It returns a
-- signed upload link for full.png. A second call marks it done and runs EZD-1101's completion; the render then needs
-- review, with EZD-1110's review item. The server sets tier and cost; the browser never sends them. No allowance
-- charge."; CLAUDE.md rule 4).
--
-- 1. render.ran_on gains 'device': a render traced in the member's own browser. Only public.start_device_render sets
--    it (render has no member write policy), so the free path keys on this column, never on inputs.source, which any
--    request_render caller could send.
-- 2. private.render_charge (last replaced by 20261209120300_render_worker_routing.sql): a device render's price is
--    $0.00 from the start, and its move to Needs review sets cost_usd 0 and charges nothing: charged_at stays null, so
--    it never draws the allowance and is not counted in any period's spend.
-- 3. public.start_device_render: the row, through public.request_render (same gate, Run photoreal renders, project
--    scope, checkpoint and render number; p_queue false, so no job), then pending -> running with ran_on 'device'
--    and price 0. Called only when the trace has finished, so Cancel leaves no row.
-- 4. The full image upload: renders/<tenant>/<project>/<render>/full.png, only through an upload URL the server signs,
--    only for a running device render with no job and no output yet that the signer requested, while the signer's
--    Run photoreal renders is granted (the 20261208100000 guide and mask pattern). Written once: no update or delete
--    policy.
-- 5. public.device_render_uploaded: the caller's running device render whose full.png is in storage; answers its
--    company, project and number so the server's secret-key completion (server/renders/device.ts) can write the
--    copies and move it to Needs review. public.fail_device_render: running -> failed (never charged) when the upload
--    could not be made.

-- 1. Where a render ran.
alter table public.render drop constraint render_ran_on_check;
alter table public.render
  add constraint render_ran_on_check check (ran_on is null or ran_on in ('cloud', 'worker', 'device'));

-- 2. The charge.
create or replace function private.render_charge()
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
  if new.ran_on = 'device' then
    new.price_usd := 0;
    if new.status = 'needs_review' then
      new.cost_usd := 0;
    end if;
    return new;
  end if;
  if new.status = 'needs_review' and new.charged_at is null
    and (tg_op = 'INSERT' or old.status in ('pending', 'running')) then
    if new.ran_on = 'worker' then
      new.cost_usd := 0;
      new.charged_at := now();
      return new;
    end if;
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

-- 3. The row. Answers { render_id, render_no, tenant_id }.
create function public.start_device_render(
  p_project uuid,
  p_camera_view uuid default null,
  p_style text default null,
  p_inputs jsonb default '{}'::jsonb,
  p_visible_object_ids uuid[] default '{}',
  p_design_option uuid default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_made jsonb;
  v_id uuid;
  v_tenant uuid;
begin
  perform private.require_api_gate();
  if p_inputs is null or jsonb_typeof(p_inputs) <> 'object' then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  v_made := public.request_render(p_project, 'photoreal', p_camera_view, null, p_style, null,
    p_inputs || jsonb_build_object('source', 'device'), coalesce(p_visible_object_ids, '{}'), p_design_option, null,
    null, false);
  v_id := (v_made ->> 'render_id')::uuid;
  update public.render
    set status = 'running', ran_on = 'device', price_usd = 0
    where id = v_id
    returning tenant_id into v_tenant;
  return jsonb_build_object('render_id', v_id, 'render_no', (v_made ->> 'render_no')::integer,
    'tenant_id', v_tenant);
end
$$;
revoke all on function public.start_device_render(uuid, uuid, text, jsonb, uuid[], uuid) from public, anon, service_role;
grant execute on function public.start_device_render(uuid, uuid, text, jsonb, uuid[], uuid) to authenticated;

-- 4. The full image upload.
create function private.render_device_upload_allowed(p_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  v_parts text[];
  v_tenant uuid;
  v_user uuid;
  v_membership uuid;
begin
  if p_name is null or p_name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/full\.png$' then
    return false;
  end if;
  v_tenant := private.tenant_id();
  v_user := private.app_user_id();
  v_membership := nullif(auth.jwt() ->> 'membership_id', '')::uuid;
  if v_tenant is null or v_user is null or v_membership is null then return false; end if;
  v_parts := string_to_array(p_name, '/');
  if v_parts[1] is distinct from v_tenant::text then return false; end if;
  if not private.can_see_project(v_parts[2]::uuid) then return false; end if;
  if not exists (
    select 1 from public.render r
    where r.id = v_parts[3]::uuid
      and r.project_id = v_parts[2]::uuid
      and r.tenant_id = v_tenant
      and r.status = 'running'
      and r.ran_on = 'device'
      and r.job_id is null
      and r.output_path is null
      and r.created_by = v_user
  ) then
    return false;
  end if;
  return exists (
    select 1 from public.user_permission up
    where up.membership_id = v_membership and up.tenant_id = v_tenant
      and up.permission_key = 'run_photoreal_renders'
      and up.granted
  );
end $$;
revoke all on function private.render_device_upload_allowed(text) from public;
grant execute on function private.render_device_upload_allowed(text) to authenticated;

create policy storage_renders_device_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'renders'
    and (select private.storage_request_from_server())
    and current_setting('storage.operation', true) = 'storage.object.sign_upload_url'
    and private.render_device_upload_allowed(name)
  );

-- 5. The caller's running device render, checked the same way for both answers.
create function private.device_render_own(p_render uuid)
returns public.render
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_row public.render;
begin
  perform private.require_api_gate();
  v_tenant := private.tenant_id();
  if v_tenant is null or p_render is null then
    raise exception 'render_not_found' using errcode = 'P0002';
  end if;
  select * into v_row from public.render r where r.id = p_render and r.tenant_id = v_tenant for update;
  if not found or not private.can_see_project(v_row.project_id) or v_row.ran_on is distinct from 'device' then
    raise exception 'render_not_found' using errcode = 'P0002';
  end if;
  perform private.render_caller(v_row.project_id, 'photoreal');
  if v_row.created_by is distinct from private.app_user_id() then
    raise exception 'render_not_found' using errcode = 'P0002';
  end if;
  if v_row.status <> 'running' then
    raise exception 'render_not_running' using errcode = '22023';
  end if;
  return v_row;
end
$$;
revoke all on function private.device_render_own(uuid) from public, anon, authenticated, service_role;

-- Answers { render_id, render_no, tenant_id, project_id }.
create function public.device_render_uploaded(p_render uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row public.render;
  v_path text;
begin
  perform private.require_api_gate();
  v_row := private.device_render_own(p_render);
  v_path := v_row.tenant_id::text || '/' || v_row.project_id::text || '/' || v_row.id::text || '/full.png';
  if not exists (select 1 from storage.objects o where o.bucket_id = 'renders' and o.name = v_path) then
    raise exception 'render_file_missing' using errcode = 'P0002';
  end if;
  return jsonb_build_object('render_id', v_row.id, 'render_no', v_row.render_no, 'tenant_id', v_row.tenant_id,
    'project_id', v_row.project_id);
end
$$;
revoke all on function public.device_render_uploaded(uuid) from public, anon, service_role;
grant execute on function public.device_render_uploaded(uuid) to authenticated;

-- Answers { render_id }.
create function public.fail_device_render(p_render uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row public.render;
begin
  perform private.require_api_gate();
  v_row := private.device_render_own(p_render);
  update public.render set status = 'failed', error_text = 'device_upload_failed' where id = v_row.id;
  return jsonb_build_object('render_id', v_row.id);
end
$$;
revoke all on function public.fail_device_render(uuid) from public, anon, service_role;
grant execute on function public.fail_device_render(uuid) to authenticated;
