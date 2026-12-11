-- EZD-1617 (S15e Settings: Catalog Decisions 3-4 "The edge profile library ... is managed here", "Default markup is one
-- % per category under Pricing; 09 reads it"; S09 Decision 4 "Sell price = Cost x (1 + markup). Default markup per
-- category is set in Settings → Catalog"; 13b R2; AC-EZD-1617-1 "Changing the Tile markup changes the sell price only
-- for tile items"; vault/build/assumptions/EZD-1617.md Settled rows; CLAUDE.md rule 4).
--
-- 1. catalog_category.markup_pct: the category's default markup (a sell price, 13b R2; MONEY_FIELDS). Read and
--    written only with See sell prices.
-- 2. save_catalog_settings: a category row may carry `markup` (number of 0 or more, or null for none). A row without
--    the key keeps the saved markup, so a member without See sell prices never changes one; a row with it needs See
--    sell prices (42501). In the same write every live item of a category whose markup changed to a number, with no
--    markup of its own and a unit_cost, gets sell_price = cost × (1 + markup / 100), rounded half up to the cent (the
--    rounding of 20261205191609_catalog_price_check.sql). Project price snapshots are not touched.
-- 3. edge_profile: custom profiles (key custom_<12 hex>) beside the seeded seven; thickness and radius in inches.
--    add_edge_profile, update_edge_profile and delete_edge_profile are the Settings › Catalog writes (settings_catalog).
--    The six standard profiles are fixed; the seeded `custom` row and added ones are Custom. A profile offered on any
--    top cannot be removed (23503 'profile_in_use', detail = tops, hint = projects). edge_profile_usage gives the
--    counts for the card's note.

alter table public.catalog_category
  add column markup_pct numeric(7, 2) check (markup_pct is null or markup_pct >= 0);
comment on column public.catalog_category.markup_pct is
  'Default markup % for the category (S15e Pricing; a sell price, See sell prices; EZD-1617). Null = none.';

-- One snapshot of the company's settings, to tell which parts a save changed.
create or replace function private.catalog_settings_part(p_tenant uuid, p_part text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case p_part
    when 'categories' then (
      select coalesce(jsonb_agg(jsonb_build_array(c.key, c.name, c.allowance_category_id, c.markup_pct) order by c.key), '[]')
      from public.catalog_category c where c.tenant_id = p_tenant)
    when 'allowance_categories' then (
      select coalesce(jsonb_agg(jsonb_build_array(a.id, a.name) order by a.id), '[]')
      from public.allowance_category a where a.tenant_id = p_tenant)
    else (
      select coalesce(jsonb_agg(jsonb_build_array(s.id, s.name, s.contact_name, s.phone, s.email,
        s.default_lead_time_days, s.archived_at is not null) order by s.id), '[]')
      from public.supplier s where s.tenant_id = p_tenant)
  end;
$$;
revoke all on function private.catalog_settings_part(uuid, text) from public, anon, authenticated, service_role;

-- Save. p_settings is an object with any of:
--   categories: [{ key: text | null (null = a new custom category), name: text (custom only), allowance: text | null }]
--     The whole list: a custom category not listed is removed; a standard one not listed keeps its settings.
--     allowance is an allowance category name (after this save's renames).
--     EZD-1617: markup: number >= 0 | null (optional). Without the key the saved markup is kept; with it the member
--     needs see_sell_prices (42501). A markup changed to a number reprices the category's live items that have no
--     markup of their own and a unit_cost.
--   allowance_categories: [{ id: uuid | null (null = new), name: text }]  The whole list: one not listed is removed.
--   suppliers: [{ id: uuid | null, name, contact, phone, email: text | null, lead_time_days: int | null,
--     archived: boolean }]  Listed ones are added or changed; suppliers are archived, never removed.
-- A part left out is not touched. Refused: 42501 without settings_catalog; 22023 on a malformed body; 23505
-- 'name_taken' when a name repeats (ignoring case) within its list, detail = the list; 23503 'category_in_use' when a
-- custom category to remove has live items (detail = the count, hint = the key); 23503 'allowance_in_use' when an
-- allowance category to remove is used by items (detail = the count, hint = the name) or by a category (detail '0').
-- Returns the parts that changed, for catalog.settings_updated.
create or replace function public.save_catalog_settings(p_settings jsonb)
returns table (tenant_id uuid, changed text[])
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_tenant uuid := private.tenant_id();
  v_membership uuid := nullif(auth.jwt() ->> 'membership_id', '')::uuid;
  v_before jsonb := '{}';
  v_changed text[] := array[]::text[];
  v_part text;
  v_r jsonb;
  v_old record;
  v_count integer;
  v_allowance uuid;
  v_id uuid;
  v_added uuid[] := array[]::uuid[];
  v_markups jsonb;
begin
  perform private.require_api_gate();
  if v_tenant is null or v_membership is null then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.user_permission up
    join public.membership m on m.id = up.membership_id and m.tenant_id = up.tenant_id
    where up.membership_id = v_membership and up.tenant_id = v_tenant and m.status = 'active'
      and up.permission_key = 'settings_catalog' and up.granted
  ) then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  -- EZD-1617: a markup is a sell price (13b R2).
  if exists (
    select 1 from jsonb_array_elements(
      case when jsonb_typeof(p_settings -> 'categories') = 'array' then p_settings -> 'categories' else '[]' end) r
    where jsonb_typeof(r) = 'object' and r ? 'markup'
  ) and not exists (
    select 1 from public.user_permission up
    join public.membership m on m.id = up.membership_id and m.tenant_id = up.tenant_id
    where up.membership_id = v_membership and up.tenant_id = v_tenant and m.status = 'active'
      and up.permission_key = 'see_sell_prices' and up.granted
  ) then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  -- One save at a time per company (EZD-321 cap lock audit: lock before the in-use counts below).
  perform 1 from public.tenant t where t.id = v_tenant for update;

  -- Shape.
  if p_settings is null or jsonb_typeof(p_settings) <> 'object'
    or (p_settings - array['categories', 'allowance_categories', 'suppliers']) <> '{}'::jsonb then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  foreach v_part in array array['categories', 'allowance_categories', 'suppliers'] loop
    if p_settings ? v_part and (jsonb_typeof(p_settings -> v_part) <> 'array'
        or jsonb_array_length(p_settings -> v_part) > 500
        or exists (select 1 from jsonb_array_elements(p_settings -> v_part) r where jsonb_typeof(r) <> 'object')) then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
  end loop;
  if exists (
    select 1 from jsonb_array_elements(coalesce(p_settings -> 'categories', '[]')) r
    where (r - array['key', 'name', 'allowance', 'markup']) <> '{}'::jsonb
      or jsonb_typeof(coalesce(r -> 'key', 'null')) not in ('string', 'null')
      or jsonb_typeof(coalesce(r -> 'name', 'null')) not in ('string', 'null')
      or jsonb_typeof(coalesce(r -> 'allowance', 'null')) not in ('string', 'null')
      or jsonb_typeof(coalesce(r -> 'markup', 'null')) not in ('number', 'null')
  ) or exists (
    select 1 from jsonb_array_elements(coalesce(p_settings -> 'allowance_categories', '[]')) r
    where (r - array['id', 'name']) <> '{}'::jsonb
      or jsonb_typeof(coalesce(r -> 'id', 'null')) not in ('string', 'null')
      or jsonb_typeof(r -> 'name') is distinct from 'string'
  ) or exists (
    select 1 from jsonb_array_elements(coalesce(p_settings -> 'suppliers', '[]')) r
    where (r - array['id', 'name', 'contact', 'phone', 'email', 'lead_time_days', 'archived']) <> '{}'::jsonb
      or jsonb_typeof(coalesce(r -> 'id', 'null')) not in ('string', 'null')
      or jsonb_typeof(r -> 'name') is distinct from 'string'
      or jsonb_typeof(coalesce(r -> 'contact', 'null')) not in ('string', 'null')
      or jsonb_typeof(coalesce(r -> 'phone', 'null')) not in ('string', 'null')
      or jsonb_typeof(coalesce(r -> 'email', 'null')) not in ('string', 'null')
      or jsonb_typeof(coalesce(r -> 'lead_time_days', 'null')) not in ('number', 'null')
      or jsonb_typeof(coalesce(r -> 'archived', 'false')) <> 'boolean'
  ) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  -- Names repeat within a list (ignoring case).
  if exists (
    select lower(btrim(r ->> 'name')) from jsonb_array_elements(coalesce(p_settings -> 'allowance_categories', '[]')) r
    group by 1 having count(*) > 1
  ) then
    raise exception 'name_taken' using errcode = '23505', detail = 'allowance_categories';
  end if;
  if exists (
    select lower(btrim(r ->> 'name')) from jsonb_array_elements(coalesce(p_settings -> 'categories', '[]')) r
    where r ->> 'name' is not null group by 1 having count(*) > 1
  ) then
    raise exception 'name_taken' using errcode = '23505', detail = 'categories';
  end if;
  if exists (
    select lower(btrim(r ->> 'name')) from jsonb_array_elements(coalesce(p_settings -> 'suppliers', '[]')) r
    group by 1 having count(*) > 1
  ) then
    raise exception 'name_taken' using errcode = '23505', detail = 'suppliers';
  end if;

  foreach v_part in array array['categories', 'allowance_categories', 'suppliers'] loop
    v_before := v_before || jsonb_build_object(v_part, private.catalog_settings_part(v_tenant, v_part));
  end loop;

  begin
    -- 1. Allowance categories: renames (items' text follows) and new ones. Removal comes last, after the
    -- category mappings of this save.
    if p_settings ? 'allowance_categories' then
      if exists (
        select 1 from jsonb_array_elements(p_settings -> 'allowance_categories') r
        where r ->> 'id' is not null
          and not exists (
            select 1 from public.allowance_category a where a.id = (r ->> 'id')::uuid and a.tenant_id = v_tenant)
      ) then
        raise exception 'invalid_input' using errcode = '22023';
      end if;
      -- Items' text follows a rename (one statement, so two names may trade places).
      update public.catalog_item i set allowance_category = btrim(r.r ->> 'name')
      from jsonb_array_elements(p_settings -> 'allowance_categories') r(r)
      join public.allowance_category a on a.id = (r.r ->> 'id')::uuid
      where r.r ->> 'id' is not null and a.tenant_id = v_tenant and a.name <> btrim(r.r ->> 'name')
        and i.tenant_id = v_tenant and lower(i.allowance_category) = lower(a.name);
      -- Free the old names first, then set the new ones.
      update public.allowance_category a set name = a.id::text
      from jsonb_array_elements(p_settings -> 'allowance_categories') r(r)
      where r.r ->> 'id' is not null and a.id = (r.r ->> 'id')::uuid and a.name <> btrim(r.r ->> 'name');
      update public.allowance_category a set name = btrim(r.r ->> 'name')
      from jsonb_array_elements(p_settings -> 'allowance_categories') r(r)
      where r.r ->> 'id' is not null and a.id = (r.r ->> 'id')::uuid and a.name <> btrim(r.r ->> 'name');
      insert into public.allowance_category (tenant_id, name)
      select v_tenant, btrim(r ->> 'name') from jsonb_array_elements(p_settings -> 'allowance_categories') r
      where r ->> 'id' is null;
    end if;

    -- 2. Categories.
    if p_settings ? 'categories' then
      select coalesce(jsonb_object_agg(c.key, c.markup_pct), '{}') into v_markups
      from public.catalog_category c where c.tenant_id = v_tenant;
      if exists (
        select r ->> 'key' from jsonb_array_elements(p_settings -> 'categories') r
        where r ->> 'key' is not null group by 1 having count(*) > 1
      ) then
        raise exception 'invalid_input' using errcode = '22023';
      end if;
      for v_r in select r from jsonb_array_elements(p_settings -> 'categories') r loop
        v_allowance := null;
        if v_r ->> 'allowance' is not null then
          select a.id into v_allowance from public.allowance_category a
          where a.tenant_id = v_tenant and lower(a.name) = lower(btrim(v_r ->> 'allowance'));
          if v_allowance is null then
            raise exception 'invalid_input' using errcode = '22023';
          end if;
        end if;
        if v_r ->> 'key' is null then
          if v_r ->> 'name' is null then
            raise exception 'invalid_input' using errcode = '22023';
          end if;
          insert into public.catalog_category (tenant_id, key, name, is_custom, allowance_category_id, markup_pct)
          values (v_tenant, 'custom_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12),
            btrim(v_r ->> 'name'), true, v_allowance, (v_r ->> 'markup')::numeric)
          returning id into v_id;
          v_added := v_added || v_id;
        elsif v_r ->> 'key' like 'custom\_%' then
          update public.catalog_category c
          set name = btrim(v_r ->> 'name'), allowance_category_id = v_allowance,
            markup_pct = case when v_r ? 'markup' then (v_r ->> 'markup')::numeric else c.markup_pct end
          where c.tenant_id = v_tenant and c.key = v_r ->> 'key' and c.is_custom
            and (c.name, c.allowance_category_id, c.markup_pct) is distinct from (btrim(v_r ->> 'name'), v_allowance,
              case when v_r ? 'markup' then (v_r ->> 'markup')::numeric else c.markup_pct end);
          if not exists (
            select 1 from public.catalog_category c
            where c.tenant_id = v_tenant and c.key = v_r ->> 'key' and c.is_custom
          ) then
            raise exception 'invalid_input' using errcode = '22023';
          end if;
        else
          if v_r ->> 'name' is not null then
            raise exception 'invalid_input' using errcode = '22023';
          end if;
          insert into public.catalog_category as c (tenant_id, key, is_custom, allowance_category_id, markup_pct)
          values (v_tenant, v_r ->> 'key', false, v_allowance, (v_r ->> 'markup')::numeric)
          on conflict (tenant_id, key) do update set allowance_category_id = excluded.allowance_category_id,
            markup_pct = case when v_r ? 'markup' then excluded.markup_pct else c.markup_pct end
            where (c.allowance_category_id, c.markup_pct) is distinct from (excluded.allowance_category_id,
              case when v_r ? 'markup' then excluded.markup_pct else c.markup_pct end);
        end if;
      end loop;
      -- Custom categories not listed are removed, unless an item has them (AC-EZD-1609-1).
      for v_old in
        select c.id, c.key from public.catalog_category c
        where c.tenant_id = v_tenant and c.is_custom and not (c.id = any (v_added))
          and not exists (
            select 1 from jsonb_array_elements(p_settings -> 'categories') r where r ->> 'key' = c.key)
        order by c.key
      loop
        select count(*)::integer into v_count from public.catalog_item i
        where i.tenant_id = v_tenant and i.category = v_old.key and i.deleted_at is null;
        if v_count > 0 then
          raise exception 'category_in_use' using errcode = '23503', detail = v_count::text, hint = v_old.key;
        end if;
        delete from public.catalog_category c where c.id = v_old.id;
      end loop;
      -- EZD-1617 (AC-EZD-1617-1; S09 Decision 4): a category markup changed to a number reprices the category's live
      -- items that have no markup of their own and a unit_cost; items with their own markup keep theirs.
      update public.catalog_item i
      set sell_price = floor(round(i.unit_cost * 100) * (100 + c.markup_pct) / 100 + 0.5) / 100
      from public.catalog_category c
      where c.tenant_id = v_tenant and i.tenant_id = v_tenant and i.category = c.key
        and c.markup_pct is not null
        and c.markup_pct is distinct from (v_markups ->> c.key)::numeric
        and i.markup_pct is null and i.unit_cost is not null and i.deleted_at is null
        and i.sell_price is distinct from floor(round(i.unit_cost * 100) * (100 + c.markup_pct) / 100 + 0.5) / 100;
    end if;

    -- 3. Allowance categories not listed are removed, unless an item or a category uses them.
    if p_settings ? 'allowance_categories' then
      for v_old in
        select a.id, a.name from public.allowance_category a
        where a.tenant_id = v_tenant
          and not exists (
            select 1 from jsonb_array_elements(p_settings -> 'allowance_categories') r
            where r ->> 'id' is not null and (r ->> 'id')::uuid = a.id)
          and not exists (
            select 1 from jsonb_array_elements(p_settings -> 'allowance_categories') r
            where r ->> 'id' is null and lower(btrim(r ->> 'name')) = lower(a.name))
        order by a.name
      loop
        select count(*)::integer into v_count from public.catalog_item i
        where i.tenant_id = v_tenant and lower(i.allowance_category) = lower(v_old.name) and i.deleted_at is null;
        if v_count > 0 then
          raise exception 'allowance_in_use' using errcode = '23503', detail = v_count::text, hint = v_old.name;
        end if;
        if exists (select 1 from public.catalog_category c where c.allowance_category_id = v_old.id) then
          raise exception 'allowance_in_use' using errcode = '23503', detail = '0', hint = v_old.name;
        end if;
        delete from public.allowance_category a where a.id = v_old.id;
      end loop;
    end if;

    -- 4. Suppliers.
    if p_settings ? 'suppliers' then
      for v_r in select r from jsonb_array_elements(p_settings -> 'suppliers') r loop
        if v_r ->> 'id' is null then
          insert into public.supplier (tenant_id, name, contact_name, phone, email, default_lead_time_days, archived_at)
          values (v_tenant, btrim(v_r ->> 'name'), nullif(btrim(v_r ->> 'contact'), ''),
            nullif(btrim(v_r ->> 'phone'), ''), nullif(btrim(v_r ->> 'email'), ''),
            (v_r ->> 'lead_time_days')::integer,
            case when coalesce((v_r ->> 'archived')::boolean, false) then now() end);
        else
          v_id := (v_r ->> 'id')::uuid;
          if not exists (select 1 from public.supplier s where s.id = v_id and s.tenant_id = v_tenant) then
            raise exception 'invalid_input' using errcode = '22023';
          end if;
          -- Free the old name first so two names can trade places in one save.
          update public.supplier s set name = s.id::text
          where s.id = v_id and s.name is distinct from btrim(v_r ->> 'name');
        end if;
      end loop;
      for v_r in select r from jsonb_array_elements(p_settings -> 'suppliers') r where r ->> 'id' is not null loop
        update public.supplier s set
          name = btrim(v_r ->> 'name'),
          contact_name = nullif(btrim(v_r ->> 'contact'), ''),
          phone = nullif(btrim(v_r ->> 'phone'), ''),
          email = nullif(btrim(v_r ->> 'email'), ''),
          default_lead_time_days = (v_r ->> 'lead_time_days')::integer,
          archived_at = case
            when not coalesce((v_r ->> 'archived')::boolean, false) then null
            else coalesce(s.archived_at, now()) end
        where s.id = (v_r ->> 'id')::uuid
          and (s.name, s.contact_name, s.phone, s.email, s.default_lead_time_days, s.archived_at is not null)
            is distinct from (btrim(v_r ->> 'name'), nullif(btrim(v_r ->> 'contact'), ''),
              nullif(btrim(v_r ->> 'phone'), ''), nullif(btrim(v_r ->> 'email'), ''),
              (v_r ->> 'lead_time_days')::integer, coalesce((v_r ->> 'archived')::boolean, false));
      end loop;
    end if;
  exception
    when unique_violation then
      raise exception 'name_taken' using errcode = '23505';
    when check_violation or not_null_violation or data_exception then
      raise exception 'invalid_input' using errcode = '22023';
  end;

  foreach v_part in array array['categories', 'allowance_categories', 'suppliers'] loop
    if (v_before -> v_part) is distinct from private.catalog_settings_part(v_tenant, v_part) then
      v_changed := v_changed || v_part;
    end if;
  end loop;

  return query select v_tenant, v_changed;
end
$$;

revoke all on function public.save_catalog_settings(jsonb) from public, anon, service_role;
grant execute on function public.save_catalog_settings(jsonb) to authenticated;


-- 3. Edge profile library (S15e Decision 3; vault/build/assumptions/EZD-1617.md Settled "Edge profile library").
alter table public.edge_profile drop constraint edge_profile_key_check;
alter table public.edge_profile add constraint edge_profile_key_check check (
  key in ('eased', 'bevel', 'half_bullnose', 'full_bullnose', 'ogee', 'mitered_apron', 'custom')
  or key ~ '^custom_[0-9a-f]{12}$'
);
-- Lengths in inches (Q-0561), set on custom profiles only.
alter table public.edge_profile
  add column thickness numeric(7, 3) check (thickness is null or (thickness > 0 and thickness <= 12)),
  add column radius numeric(7, 3) check (radius is null or (radius >= 0 and radius <= 12));

-- The caller's company when they hold settings_catalog; 42501 otherwise.
create function private.settings_catalog_tenant()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := private.tenant_id();
  v_membership uuid := nullif(auth.jwt() ->> 'membership_id', '')::uuid;
begin
  if v_tenant is null or v_membership is null or not exists (
    select 1 from public.user_permission up
    join public.membership m on m.id = up.membership_id and m.tenant_id = up.tenant_id
    where up.membership_id = v_membership and up.tenant_id = v_tenant and m.status = 'active'
      and up.permission_key = 'settings_catalog' and up.granted
  ) then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  return v_tenant;
end
$$;
revoke all on function private.settings_catalog_tenant() from public, anon, authenticated, service_role;

-- Add a custom profile at the end of the library. p_svg is the section drawing the route drew from the thickness and
-- radius. Refused: 42501 without settings_catalog; 22023 on a bad value; 23505 'name_taken' when another profile of
-- the company has the name (ignoring case).
create function public.add_edge_profile(p_name text, p_thickness numeric, p_radius numeric, p_svg text)
returns setof public.edge_profile
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_id uuid;
begin
  perform private.require_api_gate();
  v_tenant := private.settings_catalog_tenant();
  perform 1 from public.tenant t where t.id = v_tenant for update;
  if not exists (select 1 from public.edge_profile e where e.tenant_id = v_tenant) then
    perform private.seed_edge_profiles(v_tenant);
  end if;
  if p_name is null or p_svg is null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.edge_profile e where e.tenant_id = v_tenant and lower(e.name) = lower(btrim(p_name))
  ) then
    raise exception 'name_taken' using errcode = '23505';
  end if;
  begin
    insert into public.edge_profile (tenant_id, key, name, section_svg, position, thickness, radius)
    values (v_tenant, 'custom_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12), btrim(p_name), p_svg,
      (select coalesce(max(e.position), -1) + 1 from public.edge_profile e where e.tenant_id = v_tenant),
      p_thickness, p_radius)
    returning id into v_id;
  exception
    when check_violation or not_null_violation or data_exception then
      raise exception 'invalid_input' using errcode = '22023';
  end;
  return query select * from public.edge_profile e where e.id = v_id;
end
$$;
revoke all on function public.add_edge_profile(text, numeric, numeric, text) from public, anon, service_role;
grant execute on function public.add_edge_profile(text, numeric, numeric, text) to authenticated;

-- Change a custom profile: name, thickness and radius (null keeps each), and the drawing (null keeps it). Refused:
-- 42501 without settings_catalog; P0002 when the profile is not the company's; 22023 'standard_profile' for one of the
-- six standard profiles, or on a bad value; 23505 'name_taken'.
create function public.update_edge_profile(
  p_id uuid, p_name text, p_thickness numeric, p_radius numeric, p_svg text
)
returns setof public.edge_profile
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_row public.edge_profile;
begin
  perform private.require_api_gate();
  v_tenant := private.settings_catalog_tenant();
  select * into v_row from public.edge_profile e where e.id = p_id and e.tenant_id = v_tenant for update;
  if not found then
    raise exception 'profile_not_found' using errcode = 'P0002';
  end if;
  if v_row.key <> 'custom' and v_row.key not like 'custom\_%' then
    raise exception 'standard_profile' using errcode = '22023';
  end if;
  if p_name is not null and exists (
    select 1 from public.edge_profile e
    where e.tenant_id = v_tenant and e.id <> p_id and lower(e.name) = lower(btrim(p_name))
  ) then
    raise exception 'name_taken' using errcode = '23505';
  end if;
  begin
    update public.edge_profile e set
      name = coalesce(btrim(p_name), e.name),
      thickness = coalesce(p_thickness, e.thickness),
      radius = coalesce(p_radius, e.radius),
      section_svg = coalesce(p_svg, e.section_svg)
    where e.id = p_id;
  exception
    when check_violation or not_null_violation or data_exception then
      raise exception 'invalid_input' using errcode = '22023';
  end;
  return query select * from public.edge_profile e where e.id = p_id;
end
$$;
revoke all on function public.update_edge_profile(uuid, text, numeric, numeric, text) from public, anon, service_role;
grant execute on function public.update_edge_profile(uuid, text, numeric, numeric, text) to authenticated;

-- Remove a custom profile; returns the company (for catalog.settings_updated). Refused: 42501 without settings_catalog; P0002 when not the company's; 22023
-- 'standard_profile'; 23503 'profile_in_use' while any top offers it (detail = tops, hint = projects).
create function public.delete_edge_profile(p_id uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_key text;
  v_tops integer;
  v_projects integer;
begin
  perform private.require_api_gate();
  v_tenant := private.settings_catalog_tenant();
  -- One change at a time per company (EZD-321: lock before the in-use count; save_edge_offer adds offers).
  perform 1 from public.tenant t where t.id = v_tenant for update;
  select e.key into v_key from public.edge_profile e where e.id = p_id and e.tenant_id = v_tenant;
  if v_key is null then
    raise exception 'profile_not_found' using errcode = 'P0002';
  end if;
  if v_key <> 'custom' and v_key not like 'custom\_%' then
    raise exception 'standard_profile' using errcode = '22023';
  end if;
  select count(*)::integer, count(distinct o.project_id)::integer into v_tops, v_projects
  from public.selection_offer o
  where o.tenant_id = v_tenant and o.kind = 'edge_profile' and p_id = any (o.choices);
  if v_tops > 0 then
    raise exception 'profile_in_use' using errcode = '23503', detail = v_tops::text, hint = v_projects::text;
  end if;
  delete from public.edge_profile e where e.id = p_id;
  return v_tenant;
end
$$;
revoke all on function public.delete_edge_profile(uuid) from public, anon, service_role;
grant execute on function public.delete_edge_profile(uuid) to authenticated;

-- How many tops (and projects) offer each profile, across the company whatever the member's scope (the card's note
-- "Offered on {n} tops in {m} projects"). Any member of the company; profiles no top offers are left out.
create function public.edge_profile_usage()
returns table (profile_id uuid, tops integer, projects integer)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, count(*)::integer, count(distinct o.project_id)::integer
  from public.selection_offer o
  cross join lateral unnest(o.choices) as c(id)
  where o.tenant_id = private.tenant_id() and o.kind = 'edge_profile' and private.require_api_gate()
  group by c.id;
$$;
revoke all on function public.edge_profile_usage() from public, anon, service_role;
grant execute on function public.edge_profile_usage() to authenticated;
