-- EZD-1609 (S15e Settings: Catalog; board S15eCatalog; AC-EZD-1609-1 "A custom category in use cannot be removed";
-- vault/build/assumptions/EZD-1609.md Settled rows; CLAUDE.md rule 4): the company's catalog setup.
-- EZD-1609: one of four files (one table per file, EZD-005a T14); 20261211170003_catalog_settings.sql has the
-- functions and the catalog_item.category trigger.

create table public.supplier (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  name text not null check (name = btrim(name) and length(name) between 1 and 60),
  contact_name text check (contact_name is null or length(contact_name) <= 120),
  phone text check (phone is null or length(phone) <= 40),
  email text check (email is null or length(email) <= 320),
  default_lead_time_days integer check (default_lead_time_days is null or default_lead_time_days between 0 and 365),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index supplier_name_key on public.supplier (tenant_id, lower(name));
alter table public.supplier enable row level security;
create trigger supplier_set_updated_at before update on public.supplier
  for each row execute function public.set_updated_at();
create policy supplier_select on public.supplier for select to authenticated
  using (tenant_id = (select private.tenant_id()));
create policy supplier_api_gate on public.supplier as restrictive for all to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));
grant select, insert, update, delete on public.supplier to authenticated;
grant select, insert, update, delete on public.supplier to service_role;
comment on table public.supplier is 'Company suppliers (S15e; EZD-1609)';
