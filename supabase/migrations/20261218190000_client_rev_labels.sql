-- EZD-2181 (audit 2026-12-17 N9; S13 "pre-permit client sends are 'Version N'; Rev 0 at permit issue; changes after
-- that are ... Rev 1, 2"; vault/build/assumptions/EZD-719.md Open "The checkpoint behind a client Rev N", replaced by
-- vault/build/assumptions/EZD-2181.md): a client send made after Rev 0 reads "Rev N" on the project card and the
-- Share panel's link rows, from the permit_revision row (sent_to 'client') send_to_client wrote for its checkpoint.
-- 1. list_projects is 20261213150000's, with one more item field, revNo: the Rev of the newest sent checkpoint when
--    that send was a client Rev; absent before Rev 0 (and for a send that took no Rev). Same grants.
-- 2. list_share_links is 20261121130000's, with rev_no on each row: the client Rev that send took, else null.
--    Same checks and grants.

create or replace function public.list_projects(p_sort text, p_status text default null, p_after jsonb default null, p_search text default '')
returns jsonb language sql stable security invoker set search_path = '' as $$
  with term as (select replace(replace(replace(btrim(coalesce(p_search, '')), '\', '\\'), '%', '\%'), '_', '\_') as t),
  base as (
    select p.id, p.name, p.address, p.status, p.open_items_count, p.updated_at, p.thumbnail_path,
      (p.archived_at is not null) as archived,
      (select max(v.version_no) from public.model_version v where v.project_id = p.id and v.is_sent) as version_no,
      (select pr.rev_no from public.model_version v
        join public.permit_revision pr on pr.model_version_id = v.id and pr.sent_to = 'client'
        where v.project_id = p.id and v.is_sent
        order by v.version_no desc limit 1) as rev_no,
      (exists (select 1 from public.job j
          where j.project_id = p.id and j.kind = 'import' and j.status in ('queued', 'running'))
        or exists (select 1 from public.import_session st
          join public.job j on j.id = st.job_id and j.project_id = p.id and j.kind = 'import'
          where st.project_id = p.id and st.status in ('detecting', 'ready'))) as importing,
      (select jsonb_build_object('sentTo', r.sent_to_name, 'mine', r.requested_by = (select private.app_user_id()))
        from public.field_measure_request r
        where r.project_id = p.id and r.cancelled_at is null
          and not exists (select 1 from public.field_measure_session s
            where s.project_id = p.id and s.sent_at is not null)
          and not exists (select 1 from public.import_session st
            where st.project_id = p.id and st.source_kind = 'field_measure')) as field_measure_wait,
      (select jsonb_build_object('name', u.name, 'email', u.email)
        from public.edit_lock l
        join public.app_user u on u.id = l.holder_app_user_id
        where l.project_id = p.id and l.holder_app_user_id <> (select private.app_user_id())) as lock_holder,
      c.name as client_name,
      (c.name is null) as client_missing,
      left(lower(coalesce(c.name, '')), 500) as client_key,
      left(lower(p.name), 500) as name_key,
      array_position(array['draft', 'client_review', 'permit_submitted', 'approved', 'in_build', 'complete'], p.status) as status_rank
    from public.project p
    left join public.customer c on c.id = p.customer_id
    cross join term
    where not p.is_benchmark
      and p_sort in ('edited', 'name', 'client', 'status', 'open_items')
      and (case when p_status = 'archived' then p.archived_at is not null
        when p_status is null then p.archived_at is null and p.status <> 'complete'
        else p.archived_at is null and p.status = p_status end)
      and (term.t = '' or p.name ilike '%' || term.t || '%' or p.address ilike '%' || term.t || '%' or c.name ilike '%' || term.t || '%')
  ),
  after_cursor as (
    select b.* from base b
    where p_after is null or case p_sort
      when 'edited' then (b.updated_at, b.id) < ((p_after ->> 'u')::timestamptz, (p_after ->> 'id')::uuid)
      when 'name' then (b.name_key, b.id) > (p_after ->> 'n', (p_after ->> 'id')::uuid)
      when 'client' then (b.client_missing, b.client_key, b.id) > ((p_after ->> 'm')::boolean, p_after ->> 'c', (p_after ->> 'id')::uuid)
      when 'status' then b.status_rank > (p_after ->> 'r')::integer
        or (b.status_rank = (p_after ->> 'r')::integer and (b.updated_at, b.id) < ((p_after ->> 'u')::timestamptz, (p_after ->> 'id')::uuid))
      when 'open_items' then (b.open_items_count, b.updated_at, b.id) < ((p_after ->> 'o')::integer, (p_after ->> 'u')::timestamptz, (p_after ->> 'id')::uuid)
    end
  ),
  ranked as (
    select a.*, row_number() over (order by
      case when p_sort = 'name' then a.name_key end asc,
      case when p_sort = 'client' then a.client_missing end asc,
      case when p_sort = 'client' then a.client_key end asc,
      case when p_sort = 'status' then a.status_rank end asc,
      case when p_sort = 'open_items' then a.open_items_count end desc,
      case when p_sort in ('edited', 'status', 'open_items') then a.updated_at end desc,
      case when p_sort in ('name', 'client') then a.id end asc,
      case when p_sort in ('edited', 'status', 'open_items') then a.id end desc) as rn
    from after_cursor a
  )
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'id', r.id, 'name', r.name, 'clientName', r.client_name, 'address', r.address,
        'status', r.status, 'openItems', r.open_items_count, 'hasThumbnail', r.thumbnail_path is not null,
        'versionNo', r.version_no, 'archived', r.archived, 'importing', r.importing)
        || case when r.field_measure_wait is null then '{}'::jsonb
          else jsonb_build_object('fieldMeasureWait', r.field_measure_wait) end
        || case when r.lock_holder is null then '{}'::jsonb
          else jsonb_build_object('lockHolder', r.lock_holder) end
        || case when r.rev_no is null then '{}'::jsonb
          else jsonb_build_object('revNo', r.rev_no) end
      order by r.rn) from ranked r where r.rn <= 48), '[]'::jsonb),
    'next', (select jsonb_build_object('id', r.id, 'u', r.updated_at, 'n', r.name_key,
        'm', r.client_missing, 'c', r.client_key, 'r', r.status_rank, 'o', r.open_items_count)
      from ranked r where r.rn = 48 and exists (select 1 from ranked x where x.rn = 49)));
$$;

revoke all on function public.list_projects(text, text, jsonb, text) from public, anon, service_role;
grant execute on function public.list_projects(text, text, jsonb, text) to authenticated;

create or replace function public.list_share_links(p_project uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
begin
  perform private.require_api_gate();
  perform private.require_send_to_client();
  v_tenant := private.tenant_id();

  if p_project is null or not private.can_see_project(p_project) then
    raise exception 'project_not_found' using errcode = 'P0002';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', s.id,
      'version_no', v.version_no,
      'rev_no', pr.rev_no,
      'recipient', s.recipients -> 0,
      'email_sent_at', s.email_sent_at,
      'created_at', s.created_at,
      'expires_at', s.expires_at,
      'renewed_at', s.renewed_at,
      'revoked_at', s.revoked_at,
      'status', case
        when s.revoked_at is not null then 'revoked'
        when s.expires_at <= now() then 'expired'
        else 'active' end
    ) order by s.created_at desc, s.id)
    from public.sent_package s
    join public.model_version v on v.id = s.model_version_id
    left join public.permit_revision pr on pr.model_version_id = v.id and pr.sent_to = 'client'
    where s.project_id = p_project and s.tenant_id = v_tenant and s.kind = 'client'
  ), '[]'::jsonb);
end
$$;

revoke all on function public.list_share_links(uuid) from public, anon, authenticated, service_role;
grant execute on function public.list_share_links(uuid) to authenticated;
