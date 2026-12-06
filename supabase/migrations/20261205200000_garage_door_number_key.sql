-- EZD-650 (vault/build/assumptions/EZD-650.md Settled "Garage door number and schedule"; Q-0789): a garage door takes
-- the door number series, as packages/geometry/src/numbers.ts numberKeyOf does. The key function is the one of
-- 20261109100000_number_model_objects.sql with garage_door read as door; nothing else changes.
create or replace function private.object_number_key(p_type text, p_data jsonb)
returns text language plpgsql immutable parallel safe set search_path = '' as $$
begin
  if jsonb_typeof(p_data -> 'attributes') is distinct from 'object' then return null; end if;
  if p_type = 'wall' then return 'wall'; end if;
  if p_type = 'opening' and jsonb_typeof(p_data #> '{attributes,kind}') = 'string'
    and (p_data #>> '{attributes,kind}') in ('door', 'window') then
    return p_data #>> '{attributes,kind}';
  end if;
  if p_type = 'opening' and (p_data #>> '{attributes,kind}') = 'garage_door' then return 'door'; end if;
  return null;
end $$;
revoke all on function private.object_number_key(text, jsonb) from public;
grant execute on function private.object_number_key(text, jsonb) to service_role;

-- The number index holds the key function's answers, so it is rebuilt; any garage door stored before this gets the
-- next door number (the EZD-294 backfill, which numbers only keyed rows with no number).
reindex index public.model_object_number_idx;
select private.backfill_object_numbers(null);
