-- EZD-1503 Spanish display (AC-EZD-1503-1 "a keynote's Spanish in a detail opened on the phone"; R24 #9, #40;
-- vault/build/assumptions/EZD-1503.md Settled "Ticket row text"; EZD-1501 Settled "Who reads and writes the rows":
-- "Phone reads get Spanish ... through a server lookup limited to phrases in the issue the caller can open").
--
-- public.field_pack_keynotes_es(p_issue): the Spanish of the keynotes typed in the details (EZD-805) of one field
-- pack issue's model_version, as (phrase_en, text_es) rows. The phrases come from the issue itself, never from the
-- caller, so a member cannot read the company's translation store beyond the issue they can open. Answers nothing
-- unless the caller can open the issue (the field_pack_issue_select rule: the caller's company, and all projects or
-- the project listed) and the caller reads Spanish (app_user.language 'es'), so an English pack never carries
-- Spanish. A phrase with no Spanish yet is left out: the phone shows the English (Settled "When no Spanish exists
-- yet"). Read only; no new table or policy (translation keeps RLS with only the API gate policy, EZD-1501).

create function public.field_pack_keynotes_es(p_issue uuid)
returns table (phrase_en text, text_es text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := private.tenant_id();
  v_version uuid;
begin
  perform private.require_api_gate();
  if v_tenant is null or p_issue is null then
    return;
  end if;
  if not exists (
    select 1 from public.app_user u where u.id = public.current_app_user_id() and u.language = 'es'
  ) then
    return;
  end if;
  select i.model_version_id into v_version
  from public.field_pack_issue i
  where i.id = p_issue and i.tenant_id = v_tenant
    and (private.all_projects() or i.project_id = any (private.listed_project_ids()::uuid[]));
  if v_version is null then
    return;
  end if;
  return query
    select distinct t.phrase_en, t.text_es
    from public.model_version v,
      jsonb_array_elements(coalesce(v.model_json -> 'objects', '[]'::jsonb)) o,
      jsonb_array_elements(case when jsonb_typeof(o -> 'data' -> 'keynotes') = 'array'
        then o -> 'data' -> 'keynotes' else '[]'::jsonb end) k,
      public.translation t
    where v.id = v_version and v.tenant_id = v_tenant and o ->> 'type' = 'detail'
      and jsonb_typeof(k -> 'text') = 'string'
      and t.tenant_id = v_tenant
      and t.phrase_en = btrim(regexp_replace(k ->> 'text', '[ \t\n\r\f\v]+', ' ', 'g'), ' ')
      and t.text_es is not null;
end
$$;

revoke all on function public.field_pack_keynotes_es(uuid) from public, anon;
grant execute on function public.field_pack_keynotes_es(uuid) to authenticated;
