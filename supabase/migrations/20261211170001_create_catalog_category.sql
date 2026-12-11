-- EZD-1609 (S15e Settings: Catalog; board S15eCatalog; AC-EZD-1609-1 "A custom category in use cannot be removed";
-- vault/build/assumptions/EZD-1609.md Settled rows; CLAUDE.md rule 4): the company's catalog setup.
-- EZD-1609: one of four files (one table per file, EZD-005a T14); 20261211170003_catalog_settings.sql has the
-- functions and the catalog_item.category trigger.

create table public.catalog_category (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  key text not null check (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  name text check (name is null or (name = btrim(name) and length(name) between 1 and 60)),
  is_custom boolean not null default false,
  allowance_category_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, key),
  foreign key (allowance_category_id, tenant_id) references public.allowance_category (id, tenant_id),
  check (
    (is_custom and name is not null and key like 'custom\_%')
    or (not is_custom and name is null and key in ('cabinets', 'countertops', 'tile', 'plumbing_fixtures',
      'lighting', 'appliances', 'hardware', 'paint', 'windows_doors', 'trim_beams'))
  )
);
create unique index catalog_category_name_key on public.catalog_category (tenant_id, lower(name)) where is_custom;
create index catalog_category_allowance_idx on public.catalog_category (allowance_category_id)
  where allowance_category_id is not null;
alter table public.catalog_category enable row level security;
create trigger catalog_category_set_updated_at before update on public.catalog_category
  for each row execute function public.set_updated_at();
create policy catalog_category_select on public.catalog_category for select to authenticated
  using (tenant_id = (select private.tenant_id()));
create policy catalog_category_api_gate on public.catalog_category as restrictive for all to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));
grant select, insert, update, delete on public.catalog_category to authenticated;
grant select, insert, update, delete on public.catalog_category to service_role;
comment on table public.catalog_category is 'Company catalog categories: custom ones and standard-category settings (S15e; EZD-1609)';
