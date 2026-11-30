-- EZD-640 (Q-0181 "Common loads are data: every new account gets a default set, and the user can add new ones and
-- edit existing ones in Settings"; Q-0766 one list, the S15e Appliance rating defaults card; Q-0770; seed rows in
-- vault/spec/sections/09s-common-loads-seed.md; assumptions EZD-640).
--
-- private.seed_common_loads: the 16 researched rows of 09s, written into a company's appliance_rating_default list.
-- Type ids are the ones the load calc looks a default up by (EZD-614: fixture kinds, `microwave`, `wall_oven`, the
-- panel's `ac`) plus `heat_strips`, `ev_charger_32`, `ev_charger_48` and `pool_pump`. The amps column is numeric(7, 2),
-- so every value is stored exactly; VA = volts x amps (09s Rules). EV rows store nameplate amps only; the engine applies
-- the 7,200 VA floor (Q-0761).
--
-- A type the company already has keeps its row (on conflict do nothing), so a value typed on the card since EZD-614 is
-- never overwritten. No tenant trigger (the locked gate test allows triggers on tenant only for role and model_object):
-- create_company calls it (EZD-1713), seed.sql calls it for the local companies, and this migration for the companies
-- that exist when it runs.

create function private.seed_common_loads(p_tenant uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.appliance_rating_default (tenant_id, appliance_type, name, volts, amps)
  select p_tenant, v.appliance_type, v.name, v.volts, v.amps
  from (values
    ('range', 'Range', 240, 48.75),
    ('cooktop', 'Cooktop, 30"', 240, 30.8),
    ('wall_oven', 'Wall oven, 30" single', 240, 15.4),
    ('microwave', 'Microwave, over the range', 120, 14.0),
    ('hood', 'Range hood', 120, 2.5),
    ('refrigerator', 'Refrigerator (reference only)', 120, 6.5),
    ('dishwasher', 'Dishwasher', 120, 10),
    ('disposal', 'Disposal, 1/2 hp', 120, 6.3),
    ('washer', 'Clothes washer (reference only)', 120, 10),
    ('dryer', 'Dryer, electric', 240, 22.5),
    ('water_heater', 'Water heater, 50 gal', 240, 18.75),
    ('heat_strips', 'Heat strips, 10 kW', 240, 41.7),
    ('ac', 'A/C or heat pump, 3 ton', 240, 17.5),
    ('ev_charger_32', 'EV charger, 32 A', 240, 32),
    ('ev_charger_48', 'EV charger, 48 A', 240, 48),
    ('pool_pump', 'Pool pump, 1.5 hp', 240, 10.0)
  ) as v(appliance_type, name, volts, amps)
  on conflict (tenant_id, appliance_type) do nothing;
$$;

revoke all on function private.seed_common_loads(uuid) from public, anon, authenticated, service_role;

select private.seed_common_loads(id) from public.tenant;
