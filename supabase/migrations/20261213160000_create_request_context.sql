-- EZD-2156 (AC-EZD-2156-1, -4; hand-test 2026-12-13): who is calling, in one call. A signed-in page or API
-- route used to learn this in a chain of round trips (current_app_user_id, then current_permissions and
-- touch_last_active, then a tenant read); public.request_context() returns the same answers together:
--   app_user_id        public.current_app_user_id(): behind the API request gate (42501 without it), null for
--                      an unlinked user or an ended session (Q-0052 (c)). Null gives no row at all, so an ended
--                      session never reaches the policy helpers that raise.
--   tenant_id          the claim tenant as public.tenant's own RLS shows it (the read currentTenantId made).
--   membership_id, project_scope, permission_keys, listed_project_ids
--                      the row public.current_permissions() returns for the claim membership, read here with
--                      the same conditions plus one more: the membership must be the caller's own
--                      (user_id = the app user above). Null / empty when there is no such active membership.
-- Security invoker: every table is read with the caller's rights, so RLS stays the backstop and no policy
-- changes. It takes no arguments; everything comes from auth.uid() and the token claims. Executable by
-- authenticated only (ARCH Function grants); listed in GATED_RPC_CALLS (app/test-harness/rls/gate.ts).
create function public.request_context()
returns table (
  app_user_id uuid,
  tenant_id uuid,
  membership_id uuid,
  project_scope text,
  permission_keys text[],
  listed_project_ids uuid[]
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_user uuid;
begin
  v_user := public.current_app_user_id();
  if v_user is null then
    return;
  end if;

  return query
  select
    v_user,
    t.id,
    m.id,
    m.scope,
    case when m.id is null then '{}'::text[] else array(
      select up.permission_key
      from public.user_permission up
      where up.membership_id = m.id and up.granted
      order by up.permission_key
    ) end,
    case when m.id is null then '{}'::uuid[] else array(
      select mp.project_id
      from public.membership_project mp
      where mp.membership_id = m.id
      order by mp.project_id
    ) end
  from (select 1) one
  left join public.tenant t
    on t.id = nullif(auth.jwt() ->> 'tenant_id', '')::uuid
  left join public.membership m
    on m.id = nullif(auth.jwt() ->> 'membership_id', '')::uuid
    and m.status = 'active'
    and m.user_id = v_user;
end
$$;

revoke all on function public.request_context() from public, anon, service_role;
grant execute on function public.request_context() to authenticated;
