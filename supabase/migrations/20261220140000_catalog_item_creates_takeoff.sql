-- EZD-3029 (2.5D model build spec "Model data > Catalog item": "Takeoff items it adds" and "Items it creates on other
-- sheets (a dishwasher adds a dedicated circuit and a supply and drain)"; AC-EZD-3029-1..3): the items a catalog item
-- creates when placed and the takeoff items it adds. Both nullable: an item with neither reads as before. Nothing reads
-- the values yet (placing and removing the created items is EZD-3034; the takeoff lines are a takeoff ticket) and none
-- are seeded here. The existing row policies (catalog_item_select, the write policies and the API gate) cover the new
-- columns; no new policy.
--
--   creates        a list of up to 8 entries { "kind": circuit | water_supply | drain | gas | ice_maker_box }
--   takeoff_items  a list of up to 20 entries { "name": 1 to 120 characters, "unit": EA | LF | SF, "quantity": > 0 }
-- These checks hold the list type and length (the ticket); the entry shapes are the server input check's
-- (app/src/server/catalog/creates-takeoff.ts). jsonb_array_length is only reached for an array (a case, not an and, so a
-- non-array fails the check rather than raising), and each check is coalesced to false.
alter table public.catalog_item
  add column creates jsonb,
  add column takeoff_items jsonb;

alter table public.catalog_item
  add constraint catalog_item_creates_check check (
    creates is null
    or coalesce(
      case when jsonb_typeof(creates) = 'array' then jsonb_array_length(creates) <= 8 else false end,
      false
    )
  ),
  add constraint catalog_item_takeoff_items_check check (
    takeoff_items is null
    or coalesce(
      case when jsonb_typeof(takeoff_items) = 'array' then jsonb_array_length(takeoff_items) <= 20 else false end,
      false
    )
  );

comment on column public.catalog_item.creates is
  'EZD-3029: items it creates when placed, up to 8 [{kind circuit|water_supply|drain|gas|ice_maker_box}]';
comment on column public.catalog_item.takeoff_items is
  'EZD-3029: takeoff items it adds, up to 20 [{name 1-120 chars, unit EA|LF|SF, quantity > 0}]';
