-- EZD-1618 (Q-0793 "a budget per allowance category for each project with the amount over or under"; 13b R2;
-- AC-EZD-1618-1..3; vault/build/assumptions/EZD-1618.md Settled "Allowance budgets (Q-0793)"; CLAUDE.md rule 4).
--
-- allowance_budget: one row per project and allowance category (EZD-1609), the budget the client was given, in dollars
-- (budget_amount, numeric(12,2), at least 0). A sell-side value: budget_amount is in MONEY_FIELDS (See sell prices), so members read and
-- write it only through the server route, which checks See sell prices; the restrictive API gate policy refuses a
-- browser client. No edit lock (not model data). A cleared budget deletes the row.
-- RLS: the EZD-006 template (tenant from the claim, then project scope). The category belongs to the same company
-- (composite foreign key on allowance_category (id, tenant_id)); removing the category or the project removes the row.

create table public.allowance_budget (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  project_id uuid not null,
  allowance_category_id uuid not null,
  budget_amount numeric(12, 2) not null check (budget_amount >= 0),
  updated_by uuid references public.app_user (id) on delete set null,
  updated_at timestamptz not null default now(),
  foreign key (project_id, tenant_id) references public.project (id, tenant_id) on delete cascade,
  foreign key (allowance_category_id, tenant_id) references public.allowance_category (id, tenant_id) on delete cascade,
  constraint allowance_budget_once unique (project_id, allowance_category_id)
);

create index allowance_budget_tenant_id_idx on public.allowance_budget (tenant_id);
create index allowance_budget_category_idx on public.allowance_budget (allowance_category_id);

alter table public.allowance_budget enable row level security;

create trigger allowance_budget_set_updated_at before update on public.allowance_budget
  for each row execute function public.set_updated_at();

create policy allowance_budget_select on public.allowance_budget
  for select to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

create policy allowance_budget_insert on public.allowance_budget
  for insert to authenticated
  with check (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

create policy allowance_budget_update on public.allowance_budget
  for update to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  )
  with check (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

create policy allowance_budget_delete on public.allowance_budget
  for delete to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

create policy allowance_budget_api_gate on public.allowance_budget as restrictive for all to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));

grant select, insert, update, delete on public.allowance_budget to authenticated;
grant select, insert, update, delete on public.allowance_budget to service_role;

comment on table public.allowance_budget is 'Project allowance budgets per allowance category (Q-0793; EZD-1618)';
