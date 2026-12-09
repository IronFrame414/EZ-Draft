-- EZD-1104a (part 2 of 4; see 20261209120000_render_worker.sql): the one-time worker token table.

create table public.render_worker_token (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid references public.app_user (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);

create index render_worker_token_tenant_id_idx on public.render_worker_token (tenant_id);
create index render_worker_token_created_by_idx on public.render_worker_token (created_by);

alter table public.render_worker_token enable row level security;

create policy render_worker_token_none on public.render_worker_token
  for all to authenticated
  using (tenant_id = (select private.tenant_id()) and false)
  with check (tenant_id = (select private.tenant_id()) and false);
create policy render_worker_token_api_gate on public.render_worker_token as restrictive for all to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));

grant select, insert, update, delete on public.render_worker_token to authenticated;
grant select, insert, update, delete on public.render_worker_token to service_role;

comment on table public.render_worker_token is 'One-time worker token, sha-256 only (S15f; EZD-1104a)';
