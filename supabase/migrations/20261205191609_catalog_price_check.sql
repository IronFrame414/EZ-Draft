-- EZD-1608 (S09 Controls "Refresh prices"; States "Price refresh results pending review"; Validation "Refresh: shows
-- 'price changed' and 'discontinued' before update"; AC-EZD-1608-1 "The snapshot changes only after the user accepts the
-- change"; vault/build/assumptions/EZD-1608.md Settled "Pending results and Accept / Reject"; 13b R2; CLAUDE.md rule 4).
--
-- 1. public.catalog_price_check: the pending result of one price check (one ai_read job), until a member accepts or
--    rejects it. read_unit_cost (the page price) is in MONEY_FIELDS. The job writes rows with the secret key.
-- 2. public.decide_price_check: Accept (the item's cost, sell recomputed, and this project's existing snapshot only; or
--    the discontinued mark) or Reject (nothing but the check's status), in one transaction.
-- RLS: the EZD-006 template and the API gate (the function checks it first). No member insert or delete policy.

create table public.catalog_price_check (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  project_id uuid not null,
  catalog_item_id uuid not null references public.catalog_item (id) on delete cascade,
  job_id uuid not null references public.job (id) on delete cascade,
  read_unit_cost numeric(12, 2) check (read_unit_cost is null or read_unit_cost >= 0),
  discontinued boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  foreign key (project_id, tenant_id) references public.project (id, tenant_id) on delete cascade,
  constraint catalog_price_check_job_once unique (job_id),
  -- A check holds a change: a new price, or discontinued.
  constraint catalog_price_check_change check (read_unit_cost is not null or discontinued)
);

create index catalog_price_check_tenant_id_idx on public.catalog_price_check (tenant_id);
create index catalog_price_check_item_idx on public.catalog_price_check (catalog_item_id);
-- One pending result per project and item: a newer check replaces the older pending one.
create unique index catalog_price_check_pending_once on public.catalog_price_check (project_id, catalog_item_id)
  where status = 'pending';

alter table public.catalog_price_check enable row level security;

create policy catalog_price_check_select on public.catalog_price_check
  for select to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

create policy catalog_price_check_update on public.catalog_price_check
  for update to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  )
  with check (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

create policy catalog_price_check_api_gate on public.catalog_price_check as restrictive for all to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));

-- No member insert or delete policy: only the price check job writes rows.
grant select, insert, update, delete on public.catalog_price_check to authenticated;
grant select, insert, update, delete on public.catalog_price_check to service_role;

comment on table public.catalog_price_check is 'Data model entity: catalog_price_check (EZD-1608)';

-- Accept or Reject one pending check, under the caller's session (RLS decides what is visible and writable). Returns the
-- decided check, or no row when there is no pending check the caller may see. Accept: a new price becomes the item's
-- cost, sell is cost x (1 + markup / 100) rounded half up to the cent when the item has a markup (S09 Decision 4; with
-- none, sell stays), and this project's snapshot, when there is one, takes the item's new cost and sell (Accept never
-- adds a snapshot); discontinued marks the item. Other projects' snapshots never change.
create function public.decide_price_check(p_check uuid, p_accept boolean)
returns table (
  tenant_id uuid,
  project_id uuid,
  catalog_item_id uuid,
  price_changed boolean,
  discontinued boolean
)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  c public.catalog_price_check%rowtype;
  item record;
begin
  perform private.require_api_gate();
  select * into c from public.catalog_price_check pc
  where pc.id = p_check and pc.status = 'pending'
  for update;
  if not found then
    return;
  end if;
  if p_accept then
    if c.read_unit_cost is not null then
      update public.catalog_item ci
      set unit_cost = c.read_unit_cost,
          sell_price = case
            when ci.markup_pct is null then ci.sell_price
            else floor(round(c.read_unit_cost * 100) * (100 + ci.markup_pct) / 100 + 0.5) / 100
          end
      where ci.id = c.catalog_item_id
      returning ci.unit_cost, ci.sell_price into item;
      if not found then
        return;
      end if;
      -- Only a snapshot already taken (the item placed in this project) changes; Accept never adds one (Decision 6).
      update public.project_price_snapshot s
      set unit_cost = item.unit_cost, sell_price = item.sell_price, captured_at = now()
      where s.project_id = c.project_id and s.catalog_item_id = c.catalog_item_id;
    end if;
    if c.discontinued then
      update public.catalog_item ci
      set discontinued_at = coalesce(ci.discontinued_at, now())
      where ci.id = c.catalog_item_id;
    end if;
  end if;
  update public.catalog_price_check pc
  set status = case when p_accept then 'accepted' else 'rejected' end, decided_at = now()
  where pc.id = c.id;
  return query select c.tenant_id, c.project_id, c.catalog_item_id,
    (p_accept and c.read_unit_cost is not null), (p_accept and c.discontinued);
end;
$$;

revoke all on function public.decide_price_check(uuid, boolean) from public, anon, service_role;
grant execute on function public.decide_price_check(uuid, boolean) to authenticated;

