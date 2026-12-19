-- EZD-2182 (07 import.completed row "Detection finishing is import.ready (new): Import review can open and the
-- uploader is notified"; audit 2026-12-17 N11; Josh delegated 2026-12-17): a twelfth notification kind,
-- import_ready, in app only. The import job (service_role) calls public.notify_import_ready once detection has
-- written a session; it notifies the member who started the import (job.created_by) with a link to Import review.
-- No email: private.create_notification queues no notification_email job for this kind, whatever the setting.

alter table public.notification
  drop constraint notification_kind_check,
  add constraint notification_kind_check check (kind in (
    'client_response', 'field_conflict', 'field_measurements_received', 'render_finished', 'edit_request',
    'sync_conflict', 'cleanup_due', 'render_allowance_refilled', 'field_pack_issued', 'field_measurement_rejected',
    'render_credits_used', 'import_ready'
  ));

alter table public.notification_setting
  drop constraint notification_setting_kind_check,
  add constraint notification_setting_kind_check check (kind in (
    'client_response', 'field_conflict', 'field_measurements_received', 'render_finished', 'edit_request',
    'sync_conflict', 'cleanup_due', 'render_allowance_refilled', 'field_pack_issued', 'field_measurement_rejected',
    'render_credits_used', 'import_ready'
  ));

-- As 20261211210000_render_credits.sql, with all twelve kinds.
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
    'render_credits_used', 'import_ready'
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

-- As 20261104094234_apply_notification_settings.sql, with no email job for an in-app-only kind (import_ready).
create or replace function private.create_notification(
  p_tenant_id uuid,
  p_user_id uuid,
  p_kind text,
  p_project_id uuid,
  p_payload jsonb,
  p_link text
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_membership uuid;
  v_scope text;
  v_id uuid;
  v_in_app boolean;
  v_email boolean;
begin
  if p_tenant_id is null or p_user_id is null or p_kind is null or p_payload is null or p_link is null then
    raise exception 'invalid_notification' using errcode = '22023';
  end if;

  select m.id, m.scope into v_membership, v_scope
  from public.membership m
  where m.tenant_id = p_tenant_id and m.user_id = p_user_id and m.status = 'active';
  if v_membership is null then
    return null;
  end if;

  if p_project_id is not null then
    if not exists (
      select 1 from public.project p where p.id = p_project_id and p.tenant_id = p_tenant_id
    ) then
      return null;
    end if;
    if v_scope = 'listed' and not exists (
      select 1 from public.membership_project mp
      where mp.membership_id = v_membership and mp.project_id = p_project_id
    ) then
      return null;
    end if;
  end if;

  select s.in_app, s.email into v_in_app, v_email
  from public.notification_setting s
  where s.tenant_id = p_tenant_id and s.user_id = p_user_id and s.kind = p_kind;
  v_in_app := coalesce(v_in_app, true);
  v_email := coalesce(v_email, true) and p_kind <> 'import_ready';

  insert into public.notification (tenant_id, user_id, kind, project_id, payload, link, in_app)
  values (p_tenant_id, p_user_id, p_kind, p_project_id, p_payload, p_link, v_in_app)
  returning id into v_id;

  if v_email then
    insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, run_after)
    values (p_tenant_id, null, 'notification_email', jsonb_build_object('notificationId', v_id), 'queued', 5, now());
  end if;

  return v_id;
end
$$;

revoke all on function private.create_notification(uuid, uuid, text, uuid, jsonb, text) from public;

-- The import job's notice (service_role only): the member who started import job p_job of company p_tenant is told
-- the import is ready to review. The job calls it only from a run that wrote a session, so a second run of the same
-- job sends nothing and a Retry (retry_import re-queues the same job) sends a fresh notice. Returns the notification
-- id, or null when nothing was sent (no starter, or the starter no longer sees the project).
create function public.notify_import_ready(p_tenant uuid, p_job uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_project uuid;
  v_user uuid;
  v_link text;
begin
  select j.project_id, j.created_by into v_project, v_user
  from public.job j
  where j.id = p_job and j.tenant_id = p_tenant and j.kind = 'import';
  if v_project is null or v_user is null then
    return null;
  end if;
  v_link := '/projects/' || v_project::text || '/import/' || p_job::text;
  return private.create_notification(p_tenant, v_user, 'import_ready', v_project, '{}'::jsonb, v_link);
end
$$;

revoke all on function public.notify_import_ready(uuid, uuid) from public, anon, authenticated;
grant execute on function public.notify_import_ready(uuid, uuid) to service_role;
