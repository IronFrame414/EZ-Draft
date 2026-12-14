-- EZD-2148 (Q-0934; S01 States "Locked by another editor: card can show the editor's initials"; AC-EZD-2148-1..3):
-- list_projects is 20261125120000's, with one more item field, lockHolder: when another member holds the
-- project's edit lock, { name, email } of the holder (the server turns them into the name and initials and never
-- sends the email to the browser); the caller's own lock, a free lock and no lock row leave the field absent.
-- Security invoker: edit_lock and app_user are read under their own RLS (the claim tenant and the viewer's
-- scope; app_user only for members of the caller's company), so a holder outside the company reads as none.
-- list_project_lock_holders gives the same field for given project ids, for the Projects page's refresh of the
-- cards already on screen. At most 500 ids (more is an error). Same grants as list_projects.
-- private.edit_lock_member_broadcast (AC-EZD-2148-2; architecture Realtime "Clients never broadcast", "Payload
-- rule"): when an edit lock's holder changes (taken, released, auto released, handed over), every active member of
-- the project's company whose scope covers the project gets project_lock.changed { projectId } on their user
-- channel, which the Projects page already holds (the bell); the page then reads list_project_lock_holders again.
-- Ids only, never a name. No other company's member is sent anything.
create or replace function public.list_projects(p_sort text, p_status text default null, p_after jsonb default null, p_search text default '')
returns jsonb language sql stable security invoker set search_path = '' as $$
  with term as (select replace(replace(replace(btrim(coalesce(p_search, '')), '\', '\\'), '%', '\%'), '_', '\_') as t),
  base as (
    select p.id, p.name, p.address, p.status, p.open_items_count, p.updated_at, p.thumbnail_path,
      (p.archived_at is not null) as archived,
      (select max(v.version_no) from public.model_version v where v.project_id = p.id and v.is_sent) as version_no,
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
      order by r.rn) from ranked r where r.rn <= 48), '[]'::jsonb),
    'next', (select jsonb_build_object('id', r.id, 'u', r.updated_at, 'n', r.name_key,
        'm', r.client_missing, 'c', r.client_key, 'r', r.status_rank, 'o', r.open_items_count)
      from ranked r where r.rn = 48 and exists (select 1 from ranked x where x.rn = 49)));
$$;

revoke all on function public.list_projects(text, text, jsonb, text) from public, anon, service_role;
grant execute on function public.list_projects(text, text, jsonb, text) to authenticated;

create or replace function public.list_project_lock_holders(p_project_ids uuid[])
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  if coalesce(cardinality(p_project_ids), 0) > 500 then
    raise exception 'too_many_ids' using errcode = '22023';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('projectId', l.project_id,
        'lockHolder', jsonb_build_object('name', u.name, 'email', u.email)) order by l.project_id)
      from public.edit_lock l
      join public.app_user u on u.id = l.holder_app_user_id
      where l.project_id = any (coalesce(p_project_ids, '{}'::uuid[]))
        and l.holder_app_user_id <> (select private.app_user_id())), '[]'::jsonb);
end
$$;

revoke all on function public.list_project_lock_holders(uuid[]) from public, anon, service_role;
grant execute on function public.list_project_lock_holders(uuid[]) to authenticated;

create function private.edit_lock_member_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
begin
  if tg_op = 'UPDATE' and old.holder_app_user_id is not distinct from new.holder_app_user_id then
    return null;
  end if;
  if tg_op = 'INSERT' and new.holder_app_user_id is null then
    return null;
  end if;
  for v_user in
    select m.user_id from public.membership m
    where m.tenant_id = new.tenant_id and m.status = 'active'
      and (m.scope = 'all' or exists (select 1 from public.membership_project mp
        where mp.membership_id = m.id and mp.project_id = new.project_id))
  loop
    perform private.broadcast_user(v_user, 'project_lock.changed', jsonb_build_object('projectId', new.project_id));
  end loop;
  return null;
end
$$;

revoke all on function private.edit_lock_member_broadcast() from public;

create trigger edit_lock_member_broadcast
  after insert or update of holder_app_user_id on public.edit_lock
  for each row execute function private.edit_lock_member_broadcast();
