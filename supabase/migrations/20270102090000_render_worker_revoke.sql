-- EZD-2240 (spec readiness audit 2027-01-02 R1; AC-EZD-2240-1, AC-EZD-2240-4): Settings > Render worker's Revoke.
-- One member function (authenticated, settings_render_models, the same switch as render_worker_connect): the
-- company's current worker is revoked at once (its key gets 401 on every worker route) and any unused connect token
-- stops working. No new token is made. Answers whether a worker was revoked. Only the caller's own company is touched
-- (private.tenant_id()); render_worker and render_worker_token keep their deny-all policies.

create function public.render_worker_revoke()
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := private.tenant_id();
  v_revoked boolean;
begin
  perform private.require_api_gate();
  if v_tenant is null or not private.render_worker_member('settings_render_models') then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  update public.render_worker w set revoked_at = now() where w.tenant_id = v_tenant and w.revoked_at is null;
  v_revoked := found;
  update public.render_worker_token t set used_at = now()
  where t.tenant_id = v_tenant and t.used_at is null;
  return v_revoked;
end
$$;
revoke all on function public.render_worker_revoke() from public, anon, service_role;
grant execute on function public.render_worker_revoke() to authenticated;
