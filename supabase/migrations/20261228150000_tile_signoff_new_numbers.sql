-- EZD-3075a (new sheet numbers; vault/build/assumptions/EZD-3075a.md): the tile layout sheet is now A-5, and A-5.1 ...
-- for further floors (app/src/lib/sheets/trade-sheets.ts, tile-signoff.ts isTileSheet). project_selection_offers
-- (20261209150000_tile_signoff.sql's body, unchanged but for the sheet pattern) reads a client approval of a send that
-- shared A-5 or A-5.n as the tile sign-off. The old A7.0 / A7.n pattern still matches, so a sign-off on a send made
-- before the renumbering still reads as signed. Checks, revoke and grant as before.

create or replace function public.project_selection_offers(p_project uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := private.tenant_id();
begin
  perform private.require_api_gate();
  if v_tenant is null or p_project is null then
    return null;
  end if;
  if not exists (select 1 from public.project p where p.id = p_project and p.tenant_id = v_tenant)
    or not private.can_see_project(p_project) then
    return null;
  end if;
  return jsonb_build_object(
    'sent', exists (
      select 1 from public.sent_package sp
      where sp.tenant_id = v_tenant and sp.project_id = p_project and sp.kind = 'client'),
    'offers', coalesce((
      select jsonb_agg(jsonb_build_object('offerId', x.offer_id, 'kind', x.kind, 'label', x.label,
        'choice', y.choice, 'chosenAt', y.chosen_at) order by x.sent_at desc, x.ord)
      from (
        select distinct on (lower(o.value ->> 'offerId'))
          lower(o.value ->> 'offerId') as offer_id, o.value ->> 'kind' as kind, o.value ->> 'label' as label,
          sp.created_at as sent_at, o.ord
        from public.sent_package sp
        cross join lateral jsonb_array_elements(case when jsonb_typeof(sp.shared -> 'offers') = 'array'
          then sp.shared -> 'offers' else '[]'::jsonb end) with ordinality o(value, ord)
        where sp.tenant_id = v_tenant and sp.project_id = p_project and sp.kind = 'client'
          and o.value ->> 'offerId' is not null
        order by lower(o.value ->> 'offerId'), sp.created_at desc
      ) x
      left join lateral (
        -- The newest choice for the offer across the project's client sends (as project_selections), by its label on
        -- the send it was made on.
        select coalesce((
            select ch ->> 'label'
            from jsonb_array_elements(case when jsonb_typeof(sp2.shared -> 'offers') = 'array'
              then sp2.shared -> 'offers' else '[]'::jsonb end) o2
            cross join lateral jsonb_array_elements(case when jsonb_typeof(o2 -> 'choices') = 'array'
              then o2 -> 'choices' else '[]'::jsonb end) ch
            where lower(o2 ->> 'offerId') = x.offer_id and ch ->> 'key' = s.choice
            limit 1), s.choice) as choice,
          s.chosen_at
        from public.selection s
        join public.sent_package sp2 on sp2.id = s.sent_package_id and sp2.kind = 'client'
        where s.tenant_id = v_tenant and s.project_id = p_project and s.offer_id::text = x.offer_id
        order by sp2.created_at desc, s.chosen_at desc
        limit 1
      ) y on true), '[]'::jsonb),
    -- EZD-734: the newest client approval of a send that shared a tile layout sheet, or null (EZD-3075a: A-5, A-5.n; old A7.n).
    'tileSignoff', (
      select jsonb_build_object('printedName', ss.printed_name, 'approvedAt', ss.approved_at,
        'timeZone', ss.approved_tz, 'modelVersionId', ss.model_version_id)
      from public.selection_set ss
      join public.sent_package tp on tp.id = ss.sent_package_id and tp.tenant_id = ss.tenant_id
      where ss.tenant_id = v_tenant and ss.project_id = p_project and tp.kind = 'client'
        and jsonb_typeof(tp.shared -> 'sheets') = 'array'
        and exists (
          select 1 from jsonb_array_elements(tp.shared -> 'sheets') n
          where jsonb_typeof(n) = 'string' and ((n #>> '{}') ~ '^A-5(\.[1-9][0-9]*)?$' or (n #>> '{}') ~ '^A7\.[0-9]+$'))
      order by ss.approved_at desc, ss.id desc
      limit 1));
end
$$;

revoke all on function public.project_selection_offers(uuid) from public, anon, authenticated, service_role;
grant execute on function public.project_selection_offers(uuid) to authenticated;

comment on function public.project_selection_offers(uuid) is
  'The offers of a project''s client sends with the client''s newest choice or null (EZD-1211; S08 Selections list), and the tile layout sign-off (EZD-734)';
