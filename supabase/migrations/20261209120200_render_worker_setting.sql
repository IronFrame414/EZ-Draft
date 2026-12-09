-- EZD-1104a (part 3 of 4; see 20261209120000_render_worker.sql): the Use local worker first setting table.

create table public.render_worker_setting (
  tenant_id uuid primary key references public.tenant (id) on delete cascade,
  local_first boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.render_worker_setting enable row level security;

create policy render_worker_setting_select on public.render_worker_setting for select to authenticated
  using (tenant_id = (select private.tenant_id()));
create policy render_worker_setting_api_gate on public.render_worker_setting as restrictive for all to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));

-- The standard grant; no write policy (as render_tier_model): written through set_render_local_first.
grant select, insert, update, delete on public.render_worker_setting to authenticated;
grant select, insert, update, delete on public.render_worker_setting to service_role;

comment on table public.render_worker_setting is 'S15f Use local worker first (EZD-1104a)';
