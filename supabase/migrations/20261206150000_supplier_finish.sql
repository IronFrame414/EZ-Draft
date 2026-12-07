-- EZD-920 (S12 Controls "Suggested catalog matches ... AI suggests catalog items from the rendering (door style, color,
-- counter, hardware) to confirm"; Decisions 5 "each with Confirm or Skip"; Q-0785 "Confirm saves it for the supplier
-- file only; Confirm and apply also sets it on the cabinets linked to that rendering (needs Edit model and the edit
-- lock). Skip as before"; AC-EZD-920-1 "Skipped suggestions are not saved"; vault/build/assumptions/EZD-920.md Settled
-- "What Confirm saves"). This migration adds:
-- 1. supplier_finish: one row per catalog item confirmed as a finish of one supplier rendering (kind door_style, color,
--    counter or hardware). Members read the rows of projects in their scope (EZD-006 template); rows are written only
--    by the function below (no insert, update or delete policy, so RLS refuses member writes). Skip writes nothing.
-- 2. public.confirm_supplier_finish: Add markup, the project scope and the edit lock at the epoch sent (as Read codes'
--    confirm_supplier_suggestion, EZD-918); with p_applied also Edit model (Q-0785). The item must be one the finished
--    Suggested finishes job of the project suggested for that kind (read from the job's result here, never from the
--    request). Confirming an item already confirmed for the file and kind keeps the one row; p_applied stamps applied_at
--    once. The model change of Confirm and apply is saved by the route through save_objects before this call.
-- No money fields (03b rule 2).

create table public.supplier_finish (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  project_id uuid not null,
  source_file_id uuid not null references public.source_file (id) on delete cascade,
  kind text not null check (kind in ('door_style', 'color', 'counter', 'hardware')),
  catalog_item_id uuid not null references public.catalog_item (id) on delete cascade,
  confirmed_by uuid references public.app_user (id) on delete set null,
  confirmed_at timestamptz not null default now(),
  applied_at timestamptz,
  foreign key (project_id, tenant_id) references public.project (id, tenant_id) on delete cascade,
  unique (source_file_id, kind, catalog_item_id)
);

create index supplier_finish_tenant_id_idx on public.supplier_finish (tenant_id);
create index supplier_finish_project_id_idx on public.supplier_finish (project_id);
create index supplier_finish_catalog_item_id_idx on public.supplier_finish (catalog_item_id);

alter table public.supplier_finish enable row level security;

-- EZD-006 policy template: tenant from the claim, then project scope.
create policy supplier_finish_select on public.supplier_finish
  for select to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

create policy supplier_finish_api_gate on public.supplier_finish as restrictive for all
  to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));

grant select, insert, update, delete on public.supplier_finish to authenticated;
grant select, insert, update, delete on public.supplier_finish to service_role;

comment on table public.supplier_finish is
  'Finishes confirmed from a supplier rendering''s Suggested finishes (S12; EZD-920)';

-- Answers { status: 'ok', id, applied_at } or { status: 'stale_lock_epoch' }. Raises 42501 (no Add markup, or no Edit
-- model with p_applied), P0002 (project, job, suggestion, file or item not found) or 22023 (a kind that is not one).
create function public.confirm_supplier_finish(
  p_project uuid,
  p_job uuid,
  p_kind text,
  p_item uuid,
  p_applied boolean,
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
  v_row public.supplier_finish;
begin
  perform private.require_api_gate();
  select c.tenant_id, c.app_user_id into v_tenant, v_user from private.markup_caller(p_project, 'add_markup') c;
  if coalesce(p_applied, false) and not private.markup_granted('edit_model') then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('door_style', 'color', 'counter', 'hardware')
    or (coalesce(p_applied, false) and p_kind = 'hardware')
  then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  -- The finished Suggested finishes job of the project that suggested this item for this kind.
  select (j.payload -> 'input' ->> 'sourceFileId')::uuid into v_file
  from public.job j
  where j.id = p_job and j.tenant_id = v_tenant and j.project_id = p_project
    and j.kind = 'ai_read' and j.status = 'done'
    and j.payload ->> 'purpose' = 'supplier.suggest_finishes'
    and jsonb_typeof(j.result -> 'output' -> p_kind) = 'array'
    and exists (
      select 1 from jsonb_array_elements(j.result -> 'output' -> p_kind) e
      where jsonb_typeof(e) = 'object' and e ->> 'itemId' = p_item::text
    );
  if v_file is null then
    raise exception 'suggestion_not_found' using errcode = 'P0002';
  end if;
  if not exists (
    select 1 from public.source_file sf
    where sf.id = v_file and sf.tenant_id = v_tenant and sf.project_id = p_project and sf.uploaded_at is not null
      and sf.kind = 'image' and sf.supplier_name is not null
  ) then
    raise exception 'source_file_not_found' using errcode = 'P0002';
  end if;
  if not exists (
    select 1 from public.catalog_item ci
    where ci.id = p_item and ci.tenant_id = v_tenant and ci.deleted_at is null
      and (ci.project_id is null or ci.project_id = p_project)
  ) then
    raise exception 'catalog_item_not_found' using errcode = 'P0002';
  end if;

  if not private.markup_holds_lock(p_project, v_tenant, v_user, p_lock_epoch) then
    return jsonb_build_object('status', 'stale_lock_epoch');
  end if;

  insert into public.supplier_finish as f
    (tenant_id, project_id, source_file_id, kind, catalog_item_id, confirmed_by, applied_at)
  values (v_tenant, p_project, v_file, p_kind, p_item, v_user,
    case when coalesce(p_applied, false) then now() end)
  on conflict (source_file_id, kind, catalog_item_id) do update
    set applied_at = coalesce(f.applied_at, excluded.applied_at)
  returning f.* into v_row;

  return jsonb_build_object('status', 'ok', 'id', v_row.id, 'applied_at', v_row.applied_at);
end
$$;

revoke all on function public.confirm_supplier_finish(uuid, uuid, text, uuid, boolean, bigint)
  from public, anon, service_role;
grant execute on function public.confirm_supplier_finish(uuid, uuid, text, uuid, boolean, bigint) to authenticated;
