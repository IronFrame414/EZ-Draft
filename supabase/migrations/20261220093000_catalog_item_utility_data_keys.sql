-- EZD-3028 review fix: 20261220090000_catalog_item_utility_data.sql did not require each key. A missing key made a part
-- of the check NULL, and Postgres accepts a NULL check, so {} or {"va":1200,"volts":120} was stored. These checks
-- require every key (?&) and keep the "no other key" and value conditions; each part is coalesced to false.
--
--   electrical  { "va": <number >= 0>, "volts": 120 | 240, "dedicated": true | false }
--   plumbing    { "fixtureUnits": <number >= 0>, "supplySize": <inches > 0>, "drainSize": <inches > 0> }
alter table public.catalog_item
  drop constraint catalog_item_electrical_check,
  drop constraint catalog_item_plumbing_check;

alter table public.catalog_item
  add constraint catalog_item_electrical_check check (
    electrical is null
    or coalesce(
      jsonb_typeof(electrical) = 'object'
      and electrical ?& array['va', 'volts', 'dedicated']
      and electrical - array['va', 'volts', 'dedicated'] = '{}'::jsonb
      and jsonb_typeof(electrical -> 'va') = 'number'
      and electrical -> 'va' >= '0'::jsonb
      and jsonb_typeof(electrical -> 'volts') = 'number'
      and electrical -> 'volts' in ('120'::jsonb, '240'::jsonb)
      and jsonb_typeof(electrical -> 'dedicated') = 'boolean',
      false
    )
  ),
  add constraint catalog_item_plumbing_check check (
    plumbing is null
    or coalesce(
      jsonb_typeof(plumbing) = 'object'
      and plumbing ?& array['fixtureUnits', 'supplySize', 'drainSize']
      and plumbing - array['fixtureUnits', 'supplySize', 'drainSize'] = '{}'::jsonb
      and jsonb_typeof(plumbing -> 'fixtureUnits') = 'number'
      and plumbing -> 'fixtureUnits' >= '0'::jsonb
      and jsonb_typeof(plumbing -> 'supplySize') = 'number'
      and plumbing -> 'supplySize' > '0'::jsonb
      and jsonb_typeof(plumbing -> 'drainSize') = 'number'
      and plumbing -> 'drainSize' > '0'::jsonb,
      false
    )
  );
