-- EZD-1609 (S15e Settings: Catalog; board S15eCatalog; AC-EZD-1609-1 "A custom category in use cannot be removed";
-- vault/build/assumptions/EZD-1609.md Settled rows; CLAUDE.md rule 4): the company's catalog setup.

-- catalog_item.category: a standard key, or a custom key of the item's own company.
create function private.catalog_item_category_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.category in ('cabinets', 'countertops', 'tile', 'plumbing_fixtures', 'lighting', 'appliances', 'hardware',
      'paint', 'windows_doors', 'trim_beams') then
    return new;
  end if;
  if exists (
    select 1 from public.catalog_category c
    where c.tenant_id = new.tenant_id and c.key = new.category and c.is_custom
  ) then
    return new;
  end if;
  raise exception 'catalog_item_category' using errcode = '23514';
end
$$;
revoke all on function private.catalog_item_category_check() from public, anon, authenticated, service_role;

alter table public.catalog_item drop constraint catalog_item_category_check;
create trigger catalog_item_category_check before insert or update of category, tenant_id on public.catalog_item
  for each row execute function private.catalog_item_category_check();

-- The company's live item counts: per category ('category', key), per allowance category name ('allowance', lower
-- name) and in all ('total', ''). Deleted items (deleted_at) are left out: they are not listed or placed (EZD-1607).
-- Any member of the company; project-only items count whatever the member's scope.
create function public.catalog_settings_counts()
returns table (kind text, key text, items integer)
language sql
stable
security definer
set search_path = ''
as $$
  select 'category', i.category, count(*)::integer
  from public.catalog_item i
  where i.tenant_id = private.tenant_id() and i.deleted_at is null and private.require_api_gate()
  group by i.category
  union all
  select 'allowance', lower(i.allowance_category), count(*)::integer
  from public.catalog_item i
  where i.tenant_id = private.tenant_id() and i.deleted_at is null and i.allowance_category is not null
    and private.require_api_gate()
  group by lower(i.allowance_category)
  union all
  select 'total', '', count(*)::integer
  from public.catalog_item i
  where i.tenant_id = private.tenant_id() and i.deleted_at is null and private.require_api_gate();
$$;
revoke all on function public.catalog_settings_counts() from public, anon, service_role;
grant execute on function public.catalog_settings_counts() to authenticated;

-- One snapshot of the company's settings, to tell which parts a save changed.
create function private.catalog_settings_part(p_tenant uuid, p_part text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case p_part
    when 'categories' then (
      select coalesce(jsonb_agg(jsonb_build_array(c.key, c.name, c.allowance_category_id) order by c.key), '[]')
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
--   allowance_categories: [{ id: uuid | null (null = new), name: text }]  The whole list: one not listed is removed.
--   suppliers: [{ id: uuid | null, name, contact, phone, email: text | null, lead_time_days: int | null,
--     archived: boolean }]  Listed ones are added or changed; suppliers are archived, never removed.
-- A part left out is not touched. Refused: 42501 without settings_catalog; 22023 on a malformed body; 23505
-- 'name_taken' when a name repeats (ignoring case) within its list, detail = the list; 23503 'category_in_use' when a
-- custom category to remove has live items (detail = the count, hint = the key); 23503 'allowance_in_use' when an
-- allowance category to remove is used by items (detail = the count, hint = the name) or by a category (detail '0').
-- Returns the parts that changed, for catalog.settings_updated.
create function public.save_catalog_settings(p_settings jsonb)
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
    where (r - array['key', 'name', 'allowance']) <> '{}'::jsonb
      or jsonb_typeof(coalesce(r -> 'key', 'null')) not in ('string', 'null')
      or jsonb_typeof(coalesce(r -> 'name', 'null')) not in ('string', 'null')
      or jsonb_typeof(coalesce(r -> 'allowance', 'null')) not in ('string', 'null')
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
          insert into public.catalog_category (tenant_id, key, name, is_custom, allowance_category_id)
          values (v_tenant, 'custom_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12),
            btrim(v_r ->> 'name'), true, v_allowance)
          returning id into v_id;
          v_added := v_added || v_id;
        elsif v_r ->> 'key' like 'custom\_%' then
          update public.catalog_category c
          set name = btrim(v_r ->> 'name'), allowance_category_id = v_allowance
          where c.tenant_id = v_tenant and c.key = v_r ->> 'key' and c.is_custom
            and (c.name, c.allowance_category_id) is distinct from (btrim(v_r ->> 'name'), v_allowance);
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
          insert into public.catalog_category as c (tenant_id, key, is_custom, allowance_category_id)
          values (v_tenant, v_r ->> 'key', false, v_allowance)
          on conflict (tenant_id, key) do update set allowance_category_id = excluded.allowance_category_id
            where c.allowance_category_id is distinct from excluded.allowance_category_id;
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

-- Optional allowance summary (assumptions EZD-1609 Settled "Optional allowance summary": "The Send composer (EZD-1215)
-- gets a tick box, off by default, shown only to members with See sell prices; it is stored in sent_package.shared as
-- `allowanceSummary: true`. The EZD-1212 job then adds a last page 'Allowance summary'"). send_to_client is not
-- restated: the sends route marks the send it just made with mark_send_allowance_summary, before the client can
-- approve it (the selections PDF job runs at approval).
alter table public.sent_package drop constraint sent_package_shared_keys_check,
  add constraint sent_package_shared_keys_check check (
    shared is null
    or ((shared - array['offers', 'renders', 'sheets', 'optionGroups', 'allowanceSummary']) = '{}'::jsonb
      and (not shared ? 'allowanceSummary' or shared -> 'allowanceSummary' = 'true'::jsonb)));

-- Marks a client send the caller made in the last 15 minutes. Refused 42501 without Send to client and See sell
-- prices; P0002 when the send is not one of theirs (another company's, another member's, older, or not a client send).
create function public.mark_send_allowance_summary(p_sent_package uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := private.tenant_id();
  v_user uuid := private.app_user_id();
  v_membership uuid := nullif(auth.jwt() ->> 'membership_id', '')::uuid;
begin
  perform private.require_api_gate();
  if v_tenant is null or v_user is null or v_membership is null
    or not exists (
      select 1 from public.membership m
      where m.id = v_membership and m.tenant_id = v_tenant and m.status = 'active'
        and exists (select 1 from public.user_permission up where up.membership_id = m.id
          and up.tenant_id = m.tenant_id and up.permission_key = 'send_to_client' and up.granted)
        and exists (select 1 from public.user_permission up where up.membership_id = m.id
          and up.tenant_id = m.tenant_id and up.permission_key = 'see_sell_prices' and up.granted)
    ) then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  update public.sent_package sp
  set shared = coalesce(sp.shared, '{}'::jsonb) || jsonb_build_object('allowanceSummary', true)
  where sp.id = p_sent_package and sp.tenant_id = v_tenant and sp.kind = 'client' and sp.created_by = v_user
    and sp.created_at > clock_timestamp() - interval '15 minutes'
    and private.can_see_project(sp.project_id);
  if not found then
    raise exception 'send_not_found' using errcode = 'P0002';
  end if;
end
$$;
revoke all on function public.mark_send_allowance_summary(uuid) from public, anon, service_role;
grant execute on function public.mark_send_allowance_summary(uuid) to authenticated;
