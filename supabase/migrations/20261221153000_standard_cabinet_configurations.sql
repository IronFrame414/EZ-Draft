-- EZD-3031 (2.5D model build spec "Decisions" row "Cabinets": "Standard configurations with editable sizes"; "Model
-- data > Cabinet": catalogCode such as B24, SB36, W3030, T2484, REF36, group and counter "From the catalog";
-- AC-EZD-3031-1..4; vault/build/assumptions/EZD-3031.md): the generic line grows from the R23 base and wall boxes to
-- the standard configurations, and every company that exists now gets them.
--
-- Seeded per code, so a company that already has the R23 line (every company today) gets only the codes it lacks,
-- and running it again adds nothing. A code the company has, even one it deleted (deleted_at), is not added again.
--
--   B, DB, SB   base boxes 9" to 36" in 3" steps, 24" deep, 34 1/2" high (R23, unchanged), group base, counter.
--   W<w>        the R23 wall boxes 9" to 36", 12" deep, 30" high (unchanged; existing projects and tests use them).
--   W<w><h>     wall boxes 9" to 36" in 3" steps, heights 12, 15, 18, 24, 30, 36, 42, 12" deep, group wall.
--   T<w><h>     tall boxes 9" to 36" in 3" steps, heights 84, 90, 96, 24" deep, group tall.
--   RNG30, DW24, REF36  the appliance spaces (group appliance; counter only DW24), sized as the sample kitchen.
--   F3, F6      fillers (R23, unchanged; not boxes, so no group).
--
-- group and counter live in install_specs ({"group": ..., "counter": ...}); shape is a box of the row's size, layer and
-- plan_symbols follow EZD-3027 (a cabinet's model layer as drawing/model-layers.ts). The R23 rows seeded before get
-- the same fields (where shape is still empty), their install_specs keys kept. The existing row policies cover the rows.
create or replace function private.seed_catalog_generic_line(p_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.catalog_item
    (tenant_id, category, subcategory, line, name, model, width, depth, height, install_specs, shape, layer,
      plan_symbols)
  select p_tenant_id, 'cabinets', s.subcategory, 'Generic', s.name, s.model, s.width, s.depth, s.height,
    case when s.grp is null then '{}'::jsonb else jsonb_build_object('group', s.grp, 'counter', s.counter) end,
    case when s.grp is null then null else '{"kind": "box"}'::jsonb end,
    s.layer,
    case when s.symbol is null then null else jsonb_build_object('floor_plan', s.symbol, 'cabinets', s.symbol) end
  from (
    select t.ord, t.subcategory, t.name, t.prefix || w as model, w::numeric as width, t.depth, t.height, t.grp,
      t.counter, t.layer, t.symbol
    from (values
        (1, 'base', 'Base cabinet', 'B', 24::numeric, 34.5::numeric, 'base', true, 'base_cabinets', 'cabinet_box'),
        (2, 'drawer_base', 'Drawer base', 'DB', 24::numeric, 34.5::numeric, 'base', true, 'base_cabinets',
          'cabinet_box'),
        (3, 'sink_base', 'Sink base', 'SB', 24::numeric, 34.5::numeric, 'base', true, 'base_cabinets', 'cabinet_box'),
        (4, 'wall', 'Wall cabinet', 'W', 12::numeric, 30::numeric, 'wall', false, 'wall_cabinets',
          'wall_cabinet_box')
      ) as t (ord, subcategory, name, prefix, depth, height, grp, counter, layer, symbol)
    cross join generate_series(9, 36, 3) as w
    union all
    select 5, 'wall', 'Wall cabinet', 'W' || w || h, w, 12, h, 'wall', false, 'wall_cabinets', 'wall_cabinet_box'
    from generate_series(9, 36, 3) as w
    cross join unnest(array[12, 15, 18, 24, 30, 36, 42]) as h
    union all
    select 6, 'tall', 'Tall cabinet', 'T' || w || h, w, 24, h, 'tall', false, 'tall_cabinets', 'cabinet_box'
    from generate_series(9, 36, 3) as w
    cross join unnest(array[84, 90, 96]) as h
    union all
    select a.ord, 'appliance', a.name, a.model, a.width, a.depth, a.height, 'appliance', a.counter, a.layer,
      'appliance_box'
    from (values
        (7, 'Range space', 'RNG30', 30::numeric, 26::numeric, 34.5::numeric, false, 'base_cabinets'),
        (8, 'Dishwasher space', 'DW24', 24::numeric, 24::numeric, 34.5::numeric, true, 'base_cabinets'),
        (9, 'Refrigerator space', 'REF36', 36::numeric, 30::numeric, 70::numeric, false, 'tall_cabinets')
      ) as a (ord, name, model, width, depth, height, counter, layer)
    union all
    select 10, 'filler', 'Filler', 'F' || w, w, 24, 34.5, null, null, null, null
    from unnest(array[3, 6]) as w
  ) as s (ord, subcategory, name, model, width, depth, height, grp, counter, layer, symbol)
  where not exists (
    select 1 from public.catalog_item c
    where c.tenant_id = p_tenant_id and c.line = 'Generic' and c.project_id is null and c.model = s.model
  )
  order by s.ord, s.width, s.height;

  -- The R23 boxes seeded before this migration: the same group, counter, shape, layer and plan symbols.
  update public.catalog_item c
  set install_specs = jsonb_build_object('group', v.grp, 'counter', v.counter) || c.install_specs,
    shape = '{"kind": "box"}'::jsonb,
    layer = coalesce(c.layer, v.layer),
    plan_symbols = coalesce(c.plan_symbols, jsonb_build_object('floor_plan', v.symbol, 'cabinets', v.symbol))
  from (values
      ('base', 'base', true, 'base_cabinets', 'cabinet_box'),
      ('drawer_base', 'base', true, 'base_cabinets', 'cabinet_box'),
      ('sink_base', 'base', true, 'base_cabinets', 'cabinet_box'),
      ('wall', 'wall', false, 'wall_cabinets', 'wall_cabinet_box')
    ) as v (subcategory, grp, counter, layer, symbol)
  where c.tenant_id = p_tenant_id and c.line = 'Generic' and c.project_id is null and c.category = 'cabinets'
    and c.subcategory = v.subcategory and c.shape is null;
end;
$$;

revoke all on function private.seed_catalog_generic_line(uuid) from public;

-- Every company that exists now (cloud: Worth Properties). Companies made later get the line from the signup
-- function and supabase/seed.sql, which call this function.
select private.seed_catalog_generic_line(id) from public.tenant;
