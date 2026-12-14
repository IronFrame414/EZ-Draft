-- EZD-2147 (Josh Q-0933, 2026-12-11; security audit N2; 13b R2 puts allowance amounts and sell prices behind See sell
-- prices): the Selections PDF of a send that has the allowance summary (sent_package.shared `allowanceSummary: true`,
-- EZD-1609; its last page lists allowance amounts) needs See sell prices as well as Send to client. The client's own
-- download (client_selections_pdf, signed with the secret key) is unchanged.
--
-- 1. private.selections_pdf_has_allowance_summary(file name): whether the send of the caller's company a selections
--    PDF is named after (<send>.pdf) has the allowance summary. Security definer, so the storage policy reads the send whatever the
--    member's own sent_package reads allow (a hidden row must not read as "no summary").
-- 2. storage_exports_selections_select is made again with one more condition: no allowance summary, or the member
--    holds See sell prices.
-- 3. public.project_selections_pdf also answers `allowanceSummary` (true or false) for the send, so the route refuses
--    a member without See sell prices with 403 before signing anything.

-- 1.
create function private.selections_pdf_has_allowance_summary(p_file text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select sp.shared -> 'allowanceSummary' = 'true'::jsonb
    from public.sent_package sp
    where sp.tenant_id = private.tenant_id()
      and p_file ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$'
      and sp.id = left(p_file, 36)::uuid
  ), false);
$$;
revoke all on function private.selections_pdf_has_allowance_summary(text) from public, anon;
grant execute on function private.selections_pdf_has_allowance_summary(text) to authenticated;

-- 2.
drop policy storage_exports_selections_select on storage.objects;
create policy storage_exports_selections_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'exports'
    and (storage.foldername(name))[1] = (select private.tenant_id())::text
    and (storage.foldername(name))[3] = 'selections'
    and array_length(storage.foldername(name), 1) = 3
    and storage.filename(name) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$'
    and ((select private.all_projects())
      or (storage.foldername(name))[2] = any ((select private.listed_project_ids())::text[]))
    and exists (
      select 1 from public.user_permission up
      where up.membership_id = nullif(auth.jwt() ->> 'membership_id', '')::uuid
        and up.tenant_id = (select private.tenant_id())
        and up.permission_key = 'send_to_client'
        and up.granted)
    and (
      not private.selections_pdf_has_allowance_summary(storage.filename(name))
      or exists (
        select 1 from public.user_permission up
        where up.membership_id = nullif(auth.jwt() ->> 'membership_id', '')::uuid
          and up.tenant_id = (select private.tenant_id())
          and up.permission_key = 'see_sell_prices'
          and up.granted))
  );

-- 3.
create or replace function public.project_selections_pdf(p_project uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := private.tenant_id();
  v_send uuid;
  v_at timestamptz;
begin
  perform private.require_api_gate();
  if v_tenant is null or p_project is null then
    return null;
  end if;
  if not exists (select 1 from public.project p where p.id = p_project and p.tenant_id = v_tenant)
    or not private.can_see_project(p_project) then
    return null;
  end if;
  select ss.sent_package_id, ss.approved_at into v_send, v_at
  from public.selection_set ss
  where ss.tenant_id = v_tenant and ss.project_id = p_project
  order by ss.approved_at desc, ss.id desc
  limit 1;
  if v_send is null then
    return jsonb_build_object('sentPackageId', null);
  end if;
  return jsonb_build_object('sentPackageId', v_send, 'approvedAt', v_at)
    || (select private.selections_pdf_label(sp)
          || jsonb_build_object('allowanceSummary', coalesce(sp.shared -> 'allowanceSummary' = 'true'::jsonb, false))
        from public.sent_package sp where sp.id = v_send);
end
$$;

revoke all on function public.project_selections_pdf(uuid) from public, anon, authenticated, service_role;
grant execute on function public.project_selections_pdf(uuid) to authenticated;
