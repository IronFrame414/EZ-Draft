-- EZD-1609 (S15e Settings: Catalog; board S15eCatalog; AC-EZD-1609-1 "A custom category in use cannot be removed";
-- vault/build/assumptions/EZD-1609.md Settled rows; CLAUDE.md rule 4): the company's catalog setup.
--
-- allowance_category: the company's allowance categories (S15e "Add, rename, remove allowance categories used by items
-- and the selections PDF allowance add-on"). Names 1-60 characters, unique ignoring case. catalog_item.allowance_category
-- stays text (EZD-1605); a rename updates the items' text in the same write.
-- catalog_category: one row per custom category, and per standard category once the company saves a setting for it
-- (its allowance category). Standard categories are fixed in code (S09 Decision 1, Q-0768) and cannot be removed.
-- supplier: supplier name, contact, default lead time (whole days 0-365), archived.
--
-- Every member of the company reads the three tables (the catalog drawer's pick lists). No member writes them directly:
-- save_catalog_settings checks the Catalog settings switch (settings_catalog) and writes. Counting the items that use a
-- category is a definer read (catalog_settings_counts), so project-only items outside a member's scope still count and
-- a custom category in use is never removed.
--
-- catalog_item.category: the fixed CHECK (20261201150000) becomes a trigger that takes a standard key or a custom key of
-- the same company; anything else is refused with the same code, 23514.

-- EZD-1609: one of four files (one table per file, EZD-005a T14); 20261211170003_catalog_settings.sql has the
-- functions and the catalog_item.category trigger.

create table public.allowance_category (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  name text not null check (name = btrim(name) and length(name) between 1 and 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, tenant_id)
);
create unique index allowance_category_name_key on public.allowance_category (tenant_id, lower(name));
alter table public.allowance_category enable row level security;
create trigger allowance_category_set_updated_at before update on public.allowance_category
  for each row execute function public.set_updated_at();
create policy allowance_category_select on public.allowance_category for select to authenticated
  using (tenant_id = (select private.tenant_id()));
create policy allowance_category_api_gate on public.allowance_category as restrictive for all to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));
-- The standard grant (EZD-006 Step 6); with no insert, update or delete policy RLS refuses every member write.
grant select, insert, update, delete on public.allowance_category to authenticated;
grant select, insert, update, delete on public.allowance_category to service_role;
comment on table public.allowance_category is 'Company allowance categories (S15e; EZD-1609)';
