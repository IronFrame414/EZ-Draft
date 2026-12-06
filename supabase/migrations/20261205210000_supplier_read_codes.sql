-- EZD-918 (S12 Controls Tool: Read codes "AI reads codes and positions; results shown as suggested tags to confirm. AI
-- never edits silently"; Decisions 3 "they show as dashed suggested tags and each needs Confirm"; S12 Permissions "Tag,
-- link, Read codes: Add markup, plus edit lock"; AC-EZD-918-1 "No suggested tag becomes a tag without Confirm";
-- vault/build/assumptions/EZD-918.md Settled "Where suggested tags live until Confirm", "Numbers for tests").
-- Suggested tags live only in the result of their ai_read job (purpose supplier.read_codes). This migration adds:
-- 1. supplier_suggestion_outcome: one row per suggestion a member has confirmed or skipped (job id and the suggestion's
--    place in the job's result), so a reload shows only the suggestions still to decide. No tag data is copied here.
--    Members read the rows of projects in their scope (EZD-006 template); rows are written only by the two functions
--    below (no insert, update or delete policy, so RLS refuses member writes).
-- 2. public.confirm_supplier_suggestion: Add markup, the project scope and the edit lock at the epoch sent (as
--    add_supplier_tag). The suggestion is read from the finished job's result here, never from the request; the code
--    the route checked must be the suggestion's (case ignored). It writes one cabinet tag (status not_in_plan when no
--    box carries the code, unlinked otherwise) at the suggestion's point on view 1, with the order line of the
--    suggested line number and code when the caller holds See company costs (order reports are cost files, Q-0323) and
--    no other tag of the file uses it, and the outcome row, in one transaction.
-- 3. public.skip_supplier_suggestion: the same checks; writes only the outcome row (skipped). Nothing goes to markup.
-- A suggestion already decided answers handled and writes nothing. No money fields (03b rule 2).

create table public.supplier_suggestion_outcome (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  project_id uuid not null,
  job_id uuid not null references public.job (id) on delete cascade,
  suggestion_index integer not null check (suggestion_index between 0 and 999),
  outcome text not null check (outcome in ('confirmed', 'skipped')),
  tag_id uuid references public.markup (id) on delete set null,
  app_user_id uuid references public.app_user (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (project_id, tenant_id) references public.project (id, tenant_id) on delete cascade,
  unique (job_id, suggestion_index)
);

create index supplier_suggestion_outcome_tenant_id_idx on public.supplier_suggestion_outcome (tenant_id);
create index supplier_suggestion_outcome_project_id_idx on public.supplier_suggestion_outcome (project_id);
create index supplier_suggestion_outcome_tag_id_idx on public.supplier_suggestion_outcome (tag_id)
  where tag_id is not null;

alter table public.supplier_suggestion_outcome enable row level security;

-- EZD-006 policy template: tenant from the claim, then project scope.
create policy supplier_suggestion_outcome_select on public.supplier_suggestion_outcome
  for select to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

create policy supplier_suggestion_outcome_api_gate on public.supplier_suggestion_outcome as restrictive for all
  to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));

grant select, insert, update, delete on public.supplier_suggestion_outcome to authenticated;
grant select, insert, update, delete on public.supplier_suggestion_outcome to service_role;

comment on table public.supplier_suggestion_outcome is
  'Read codes suggestions confirmed or skipped, by job and place in its result (S12 Read codes; EZD-918)';

-- The suggestion at p_index of a finished Read codes job of the project, with the job's supplier file, or nulls.
create function private.read_codes_suggestion(p_project uuid, p_tenant uuid, p_job uuid, p_index integer)
returns table (source_file_id uuid, suggestion jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select (j.payload -> 'input' ->> 'sourceFileId')::uuid, j.result -> 'output' -> 'suggestions' -> p_index
  from public.job j
  where j.id = p_job and j.tenant_id = p_tenant and j.project_id = p_project
    and j.kind = 'ai_read' and j.status = 'done'
    and j.payload ->> 'purpose' = 'supplier.read_codes'
    and p_index is not null and p_index >= 0
    and jsonb_typeof(j.result -> 'output' -> 'suggestions' -> p_index) = 'object'
$$;

revoke all on function private.read_codes_suggestion(uuid, uuid, uuid, integer) from public, anon, authenticated;

-- Answers { status: 'ok', id, tag_status, source_file_id }, { status: 'handled' } or { status: 'stale_lock_epoch' }.
-- Raises 42501 (no Add markup), P0002 (project, job, suggestion or file not found) or 22023 (a code that is not the
-- suggestion's).
create function public.confirm_supplier_suggestion(
  p_project uuid,
  p_job uuid,
  p_index integer,
  p_code text,
  p_lock_epoch bigint
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_user uuid;
  v_file uuid;
  v_s jsonb;
  v_code text := btrim(coalesce(p_code, ''));
  v_x numeric;
  v_y numeric;
  v_line_no integer;
  v_line uuid;
  v_status text;
  v_outcome uuid;
  v_id uuid;
begin
  perform private.require_api_gate();
  select c.tenant_id, c.app_user_id into v_tenant, v_user from private.markup_caller(p_project, 'add_markup') c;

  select s.source_file_id, s.suggestion into v_file, v_s
    from private.read_codes_suggestion(p_project, v_tenant, p_job, p_index) s;
  if v_s is null or v_file is null then
    raise exception 'suggestion_not_found' using errcode = 'P0002';
  end if;
  if not exists (
    select 1 from public.source_file sf
    where sf.id = v_file and sf.tenant_id = v_tenant and sf.project_id = p_project and sf.uploaded_at is not null
      and sf.kind = 'image' and sf.supplier_name is not null
  ) then
    raise exception 'source_file_not_found' using errcode = 'P0002';
  end if;

  if jsonb_typeof(v_s -> 'x') <> 'number' or jsonb_typeof(v_s -> 'y') <> 'number'
    or jsonb_typeof(v_s -> 'code') <> 'string'
    or char_length(v_code) not between 1 and 64
    or upper(v_code) <> upper(btrim(v_s ->> 'code'))
  then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  v_x := (v_s ->> 'x')::numeric;
  v_y := (v_s ->> 'y')::numeric;
  if v_x not between 0 and 1 or v_y not between 0 and 1 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  v_line_no := case when jsonb_typeof(v_s -> 'orderLineNo') = 'number' then (v_s ->> 'orderLineNo')::integer end;

  if not private.markup_holds_lock(p_project, v_tenant, v_user, p_lock_epoch) then
    return jsonb_build_object('status', 'stale_lock_epoch');
  end if;

  insert into public.supplier_suggestion_outcome (tenant_id, project_id, job_id, suggestion_index, outcome, app_user_id)
    values (v_tenant, p_project, p_job, p_index, 'confirmed', v_user)
    on conflict (job_id, suggestion_index) do nothing
    returning id into v_outcome;
  if v_outcome is null then
    return jsonb_build_object('status', 'handled');
  end if;

  -- The suggested line (number and code), first in report upload order, not used by another tag of the file.
  if v_line_no is not null and private.markup_granted('see_company_costs') then
    select ol.id into v_line
    from public.order_line ol
    join public.source_file sf on sf.id = ol.source_file_id and sf.tenant_id = v_tenant
    where ol.project_id = p_project and ol.tenant_id = v_tenant and ol.line_no = v_line_no
      and upper(btrim(ol.code)) = upper(v_code)
      and not exists (
        select 1 from public.markup m
        where m.kind = 'cabinet_tag' and m.source_file_id = v_file and m.order_line_id = ol.id
      )
    order by sf.uploaded_at, sf.id
    limit 1;
  end if;

  v_status := case when private.supplier_tag_code_in_plan(p_project, v_tenant, v_code) then 'unlinked'
    else 'not_in_plan' end;

  begin
    insert into public.markup
      (tenant_id, project_id, target, target_id, kind, geometry, text, number, author_app_user_id,
       source_file_id, file_view, code, tag_status, order_line_id)
    values (v_tenant, p_project, 'supplier_image', v_file, 'cabinet_tag',
      jsonb_build_object('x', v_x, 'y', v_y), null, null, v_user, v_file, 1, v_code, v_status, v_line)
    returning id into v_id;
  exception
    -- Another tag took the line in between: the tag is kept without it.
    when unique_violation then
      insert into public.markup
        (tenant_id, project_id, target, target_id, kind, geometry, text, number, author_app_user_id,
         source_file_id, file_view, code, tag_status)
      values (v_tenant, p_project, 'supplier_image', v_file, 'cabinet_tag',
        jsonb_build_object('x', v_x, 'y', v_y), null, null, v_user, v_file, 1, v_code, v_status)
      returning id into v_id;
  end;

  update public.supplier_suggestion_outcome o set tag_id = v_id where o.id = v_outcome;

  return jsonb_build_object('status', 'ok', 'id', v_id, 'tag_status', v_status, 'source_file_id', v_file);
end
$$;

-- Answers { status: 'ok' }, { status: 'handled' } or { status: 'stale_lock_epoch' }. Raises 42501 (no Add markup) or
-- P0002 (project, job or suggestion not found).
create function public.skip_supplier_suggestion(p_project uuid, p_job uuid, p_index integer, p_lock_epoch bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_user uuid;
  v_s jsonb;
  v_outcome uuid;
begin
  perform private.require_api_gate();
  select c.tenant_id, c.app_user_id into v_tenant, v_user from private.markup_caller(p_project, 'add_markup') c;

  select s.suggestion into v_s from private.read_codes_suggestion(p_project, v_tenant, p_job, p_index) s;
  if v_s is null then
    raise exception 'suggestion_not_found' using errcode = 'P0002';
  end if;

  if not private.markup_holds_lock(p_project, v_tenant, v_user, p_lock_epoch) then
    return jsonb_build_object('status', 'stale_lock_epoch');
  end if;

  insert into public.supplier_suggestion_outcome (tenant_id, project_id, job_id, suggestion_index, outcome, app_user_id)
    values (v_tenant, p_project, p_job, p_index, 'skipped', v_user)
    on conflict (job_id, suggestion_index) do nothing
    returning id into v_outcome;
  return jsonb_build_object('status', case when v_outcome is null then 'handled' else 'ok' end);
end
$$;

revoke all on function public.confirm_supplier_suggestion(uuid, uuid, integer, text, bigint)
  from public, anon, service_role;
revoke all on function public.skip_supplier_suggestion(uuid, uuid, integer, bigint) from public, anon, service_role;
grant execute on function public.confirm_supplier_suggestion(uuid, uuid, integer, text, bigint) to authenticated;
grant execute on function public.skip_supplier_suggestion(uuid, uuid, integer, bigint) to authenticated;
