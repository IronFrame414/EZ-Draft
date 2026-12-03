-- EZD-817 (S15h Details, Hatches, Parts, Validation & warnings; vault/build/assumptions/EZD-817.md Settled "Standard
-- hatches and seeded parts", "Details tab", "Delete shows how many projects hold copies", "Who may edit"):
-- 1. The starting parts (board S10 parts), library_item kind `part` with data { size }, once per company: every
--    company that exists now, every company made by sign-up (private.create_company) and every company seeded by
--    supabase/seed.sql. They are ordinary rows the company edits or deletes.
-- 2. Settings > Libraries renames, duplicates and deletes company library details (public.detail): member write
--    policies for the caller's own company. The routes check the Libraries switch (settings_libraries), as
--    library_item's routes do.
-- 3. public.library_usage (a security-invoker view over the definer function private.library_usage_counts): for each
--    library detail, part or hatch, how many of the caller's company projects hold a copy in their working model (live
--    detail objects naming it). Counts only; no project, object or row of another company is visible through it, and
--    copies are never changed. It covers projects outside the member's own project scope (Settled "Delete shows how
--    many projects hold copies": a definer function returns a count only).

-- 1. The starting parts.
create function private.seed_library_parts(p_tenant uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.library_item (tenant_id, kind, name, data)
  select p_tenant, 'part', v.name, jsonb_build_object('size', v.size)
  from (values
    ('2x4 stud', '1 1/2 × 3 1/2'),
    ('2x8 blocking', '1 1/2 × 7 1/4'),
    ('Adhesive anchor', '1/2 rod · 4 1/2 embed'),
    ('Threaded rod', '1/2" dia'),
    ('Mesh sleeve', '1/2"'),
    ('LED channel', '7/8 × 1/2'),
    ('Steel bracket', ''),
    ('Lag screw', '5/16 × 3')
  ) as v(name, size)
  where not exists (
    select 1 from public.library_item i where i.tenant_id = p_tenant and i.kind = 'part');
$$;
revoke all on function private.seed_library_parts(uuid) from public, anon, authenticated, service_role;

select private.seed_library_parts(id) from public.tenant;

-- private.create_company as 20261201150001_company_signup.sql made it, with the parts seed added.
create or replace function private.create_company(
  p_signup public.company_signup,
  p_customer text,
  p_subscription text,
  p_trial_ends_at timestamptz
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_user uuid;
  v_role uuid;
  v_membership uuid;
begin
  insert into public.tenant (name, terms_accepted_at, onboarding_step)
  values (p_signup.company_name, p_signup.terms_accepted_at, 'company')
  returning id into v_tenant;

  -- A person who was in another company before (deactivated there) keeps their one app_user row.
  select u.id into v_user from public.app_user u where u.email = p_signup.email for update;
  if v_user is null then
    insert into public.app_user (name, email, language, role_preset)
    values (p_signup.person_name, p_signup.email, 'en', 'owner')
    returning id into v_user;
  end if;

  select r.id into v_role from public.role r where r.tenant_id = v_tenant and r.preset = 'owner';
  if v_role is null then
    raise exception 'owner_role_missing' using errcode = 'P0001';
  end if;

  insert into public.membership (tenant_id, user_id, status, scope, role_id)
  values (v_tenant, v_user, 'active', 'all', v_role)
  returning id into v_membership;

  perform private.seed_catalog_generic_line(v_tenant);
  perform private.seed_submittal_profile(v_tenant);
  perform private.seed_general_notes(v_tenant);
  perform private.seed_common_loads(v_tenant);
  perform private.seed_library_parts(v_tenant);

  perform public.billing_start_trial(
    v_tenant, p_customer, p_subscription, coalesce(p_trial_ends_at, now() + interval '14 days'));

  return jsonb_build_object(
    'status', 'created',
    'tenantId', v_tenant,
    'appUserId', v_user,
    'membershipId', v_membership,
    'email', p_signup.email);
end
$$;

revoke all on function private.create_company(public.company_signup, text, text, timestamptz) from public;

-- 2. Member writes on the company detail library, own company only (EZD-006 policy template; RLS never checks
-- permission rows, EZD-102). The Settings > Libraries routes check the Libraries switch, as library_item's do.
create policy detail_insert on public.detail for insert to authenticated
  with check (tenant_id = (select private.tenant_id()));
create policy detail_update on public.detail for update to authenticated
  using (tenant_id = (select private.tenant_id()))
  with check (tenant_id = (select private.tenant_id()));
create policy detail_delete on public.detail for delete to authenticated
  using (tenant_id = (select private.tenant_id()));

-- 3. Projects holding a copy, per library id, for the caller's company only.
create function private.library_usage_counts()
returns table (kind text, library_id uuid, projects integer)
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
  if v_tenant is null then
    return;
  end if;
  return query
  with live as (
    select o.project_id, o.data from public.model_object o
    where o.tenant_id = v_tenant and o.type = 'detail' and not o.deleted
  ), refs as (
    select 'detail'::text as kind, l.data ->> 'librarySourceId' as id, l.project_id from live l
    union all
    select 'part', p ->> 'libraryPartId', l.project_id
      from live l, jsonb_array_elements(coalesce(l.data -> 'parts', '[]'::jsonb)) p
    union all
    select 'hatch', h ->> 'libraryHatchId', l.project_id
      from live l, jsonb_array_elements(coalesce(l.data -> 'hatches', '[]'::jsonb)) h
  )
  select r.kind, r.id::uuid, count(distinct r.project_id)::integer
  from refs r
  where r.id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  group by r.kind, r.id;
end
$$;
revoke all on function private.library_usage_counts() from public, anon;
grant execute on function private.library_usage_counts() to authenticated;

create view public.library_usage with (security_invoker = true) as
  select u.kind, u.library_id, u.projects from private.library_usage_counts() u;
revoke all on public.library_usage from public, anon;
-- The standard grant (EZD-006 Step 6); the view reads from a function, so it is not updatable and refuses every write.
grant select, insert, update, delete on public.library_usage to authenticated;
grant select, insert, update, delete on public.library_usage to service_role;
comment on view public.library_usage is 'EZD-817: projects holding a copy of each library detail, part or hatch';
