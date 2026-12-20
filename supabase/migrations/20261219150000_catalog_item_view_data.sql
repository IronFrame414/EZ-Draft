-- EZD-3027 (2.5D model build spec "Model data > Catalog item": "3D shape: a box with parameters, or a mesh file", "Plan
-- symbol for each sheet it appears on", "Elevation symbol", "Default size and mounting height", "Discipline and layer";
-- AC-EZD-3027-1..3): the data every view draws a catalog item from. All nullable: an item with none of them reads as
-- before. The existing row policies (catalog_item_select, the write policies and the API gate) cover the new columns;
-- no new policy.
--
--   shape            { "kind": "box" } (the row's width, depth and height) or { "kind": "mesh", "path": "<file>" }.
--   plan_symbols     sheet role -> symbol id. Roles, not sheet numbers: the sheet numbering is still to be designed
--                    (audit 2026-12-19, decision row 2). Symbol ids are plain text; their drawing is EZD-3030.
--   elevation_symbol symbol id.
--   mounting_height  inches to the item's centre, positive.
--   discipline       electrical, lighting or plumbing.
--   layer            the layer the item is drawn on.
alter table public.catalog_item
  add column shape jsonb check (
    shape is null
    or (
      jsonb_typeof(shape) = 'object'
      and (
        (shape ->> 'kind' = 'box' and shape - 'kind' = '{}'::jsonb)
        or (
          shape ->> 'kind' = 'mesh'
          and jsonb_typeof(shape -> 'path') = 'string'
          and length(btrim(shape ->> 'path')) between 1 and 1024
          and shape - array['kind', 'path'] = '{}'::jsonb
        )
      )
    )
  ),
  add column plan_symbols jsonb check (
    plan_symbols is null
    or (
      jsonb_typeof(plan_symbols) = 'object'
      and plan_symbols - array['floor_plan', 'demo', 'electrical', 'plumbing', 'cabinets'] = '{}'::jsonb
      -- Every symbol id is text of 1 to 80 characters, not blank.
      and not jsonb_path_exists(
        plan_symbols,
        '$.* ? (@.type() != "string" || @ like_regex "^\\s*$" || @ like_regex "^.{81}")'
      )
    )
  ),
  add column elevation_symbol text check (
    elevation_symbol is null or length(btrim(elevation_symbol)) between 1 and 80
  ),
  add column mounting_height numeric check (mounting_height is null or mounting_height > 0),
  add column discipline text check (discipline is null or discipline in ('electrical', 'lighting', 'plumbing')),
  add column layer text check (
    layer is null
    or layer in ('walls', 'demo', 'doors_windows', 'base_cabinets', 'wall_cabinets', 'tall_cabinets', 'electrical',
      'lighting', 'plumbing', 'dimensions')
  );

comment on column public.catalog_item.shape is
  'EZD-3027: 3D shape, {kind:box} (width, depth, height) or {kind:mesh, path}';
comment on column public.catalog_item.plan_symbols is
  'EZD-3027: sheet role (floor_plan, demo, electrical, plumbing, cabinets) to plan symbol id';
comment on column public.catalog_item.mounting_height is 'EZD-3027: default mounting height, inches to centre';
