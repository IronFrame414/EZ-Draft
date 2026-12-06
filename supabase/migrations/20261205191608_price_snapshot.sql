-- EZD-1608 (S09 Controls "Price snapshot indicator"; Decision 6; 03c project_price_snapshot "Refresh shows changes before
-- applying"; AC-EZD-1608-1; vault/build/assumptions/EZD-1608.md Settled rows; 13b R2; CLAUDE.md rule 4). One table per
-- file: the price check results are 20261205191609_catalog_price_check.sql.
--
-- 1. catalog_item.discontinued_at: set when a member accepts a "discontinued" result. The card shows "Discontinued"; the
--    item can still be placed.
-- 2. public.project_price_snapshot: one row per project and catalog item, the item's cost and sell when a save first
--    linked it to the project. Both money columns are in MONEY_FIELDS; members read them only through server routes
--    (the API gate), unit_cost with See company costs and sell_price with See sell prices.
-- 3. public.snapshot_project_prices: the snapshot write of a save, once per project and item (on conflict nothing).
-- 4. private.snapshot_linked_prices: the snapshot of every item already linked in a working copy, run once here.
-- RLS: the EZD-006 template (tenant from the claim, then project scope) and the API gate (the function checks it first).
-- No delete policy.

alter table public.catalog_item add column discontinued_at timestamptz;

create table public.project_price_snapshot (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  project_id uuid not null,
  catalog_item_id uuid not null references public.catalog_item (id) on delete cascade,
  unit_cost numeric(12, 2) check (unit_cost is null or unit_cost >= 0),
  sell_price numeric(12, 2) check (sell_price is null or sell_price >= 0),
  captured_at timestamptz not null default now(),
  foreign key (project_id, tenant_id) references public.project (id, tenant_id) on delete cascade,
  constraint project_price_snapshot_once unique (project_id, catalog_item_id)
);

create index project_price_snapshot_tenant_id_idx on public.project_price_snapshot (tenant_id);
create index project_price_snapshot_item_idx on public.project_price_snapshot (catalog_item_id);

alter table public.project_price_snapshot enable row level security;

create policy project_price_snapshot_select on public.project_price_snapshot
  for select to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

create policy project_price_snapshot_insert on public.project_price_snapshot
  for insert to authenticated
  with check (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

create policy project_price_snapshot_update on public.project_price_snapshot
  for update to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  )
  with check (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

create policy project_price_snapshot_api_gate on public.project_price_snapshot as restrictive for all to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));

grant select, insert, update, delete on public.project_price_snapshot to authenticated;
grant select, insert, update, delete on public.project_price_snapshot to service_role;

comment on table public.project_price_snapshot is 'Data model entity: project_price_snapshot (EZD-1608)';

-- The snapshot of the items a save linked to the project, under the caller's session (security invoker: RLS shows only
-- the caller's company's items, and the insert policy checks the project scope). An item already snapshotted keeps its
-- first snapshot (Decision 6 "when the item is first placed").
create function public.snapshot_project_prices(p_project uuid, p_items uuid[])
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  n integer;
begin
  perform private.require_api_gate();
  insert into public.project_price_snapshot (tenant_id, project_id, catalog_item_id, unit_cost, sell_price)
  select ci.tenant_id, p_project, ci.id, ci.unit_cost, ci.sell_price
  from public.catalog_item ci
  where ci.id = any (p_items)
  on conflict (project_id, catalog_item_id) do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.snapshot_project_prices(uuid, uuid[]) from public, anon, service_role;
grant execute on function public.snapshot_project_prices(uuid, uuid[]) to authenticated;

-- Items already linked by a live object (not Demo) in a working copy (lib/catalog/placed-items.ts placedCatalogItemIds:
-- the object's attributes.catalogItemId), in the object's own company, snapshotted at today's cost and sell; an item
-- already snapshotted keeps its row. Run once here for the working copies saved before this ticket. Not executable by
-- any API role.
create function private.snapshot_linked_prices()
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  n integer;
begin
  insert into public.project_price_snapshot (tenant_id, project_id, catalog_item_id, unit_cost, sell_price)
  select distinct on (mo.project_id, ci.id) mo.tenant_id, mo.project_id, ci.id, ci.unit_cost, ci.sell_price
  from public.model_object mo
  join public.catalog_item ci
    on ci.tenant_id = mo.tenant_id
   and ci.id::text = lower(mo.data -> 'attributes' ->> 'catalogItemId')
  where not mo.deleted
    and coalesce(mo.data ->> 'status', '') <> 'demo'
    and jsonb_typeof(mo.data -> 'attributes') = 'object'
  on conflict (project_id, catalog_item_id) do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function private.snapshot_linked_prices() from public, anon, authenticated, service_role;

select private.snapshot_linked_prices();
