-- EZD-3028 (2.5D model build spec "Model data > Catalog item": "Electrical data (VA, voltage, dedicated circuit),
-- plumbing data (fixture units, supply and drain sizes)"; AC-EZD-3028-1..3): the electrical and plumbing data of a
-- catalog item. Both nullable: an item with neither reads as before. Nothing reads the values yet (the load calc is
-- EZD-3033, the plumbing uses EZD-3034) and none are seeded here. The existing row policies (catalog_item_select, the
-- write policies and the API gate) cover the new columns; no new policy.
--
--   electrical  { "va": <number >= 0>, "volts": 120 | 240, "dedicated": true | false }
--               volts as UTILITY_VOLTS (packages/geometry/src/schema/utility-point.ts).
--   plumbing    { "fixtureUnits": <number >= 0>, "supplySize": <inches > 0>, "drainSize": <inches > 0> }
-- Every key is required and no other key is allowed. Values are compared as jsonb (no casts), after the type check.
alter table public.catalog_item
  add column electrical jsonb check (
    electrical is null
    or (
      jsonb_typeof(electrical) = 'object'
      and electrical - array['va', 'volts', 'dedicated'] = '{}'::jsonb
      and jsonb_typeof(electrical -> 'va') = 'number'
      and electrical -> 'va' >= '0'::jsonb
      and jsonb_typeof(electrical -> 'volts') = 'number'
      and electrical -> 'volts' in ('120'::jsonb, '240'::jsonb)
      and jsonb_typeof(electrical -> 'dedicated') = 'boolean'
    )
  ),
  add column plumbing jsonb check (
    plumbing is null
    or (
      jsonb_typeof(plumbing) = 'object'
      and plumbing - array['fixtureUnits', 'supplySize', 'drainSize'] = '{}'::jsonb
      and jsonb_typeof(plumbing -> 'fixtureUnits') = 'number'
      and plumbing -> 'fixtureUnits' >= '0'::jsonb
      and jsonb_typeof(plumbing -> 'supplySize') = 'number'
      and plumbing -> 'supplySize' > '0'::jsonb
      and jsonb_typeof(plumbing -> 'drainSize') = 'number'
      and plumbing -> 'drainSize' > '0'::jsonb
    )
  );

comment on column public.catalog_item.electrical is
  'EZD-3028: electrical data {va >= 0, volts 120|240, dedicated boolean}';
comment on column public.catalog_item.plumbing is
  'EZD-3028: plumbing data {fixtureUnits >= 0, supplySize > 0 in, drainSize > 0 in}';
