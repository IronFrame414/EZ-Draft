-- EZD-1101 (03c render_comment; vault/build/assumptions/EZD-1101.md Settled "render_comment author"; CLAUDE.md rule 4):
-- public.render_comment, pins on a render (20261206220000_render.sql). author_user_id or client_name, never both; kind
-- internal or client. RLS: select by tenant and project scope, the API gate; no write policy (EZD-1112 adds the
-- write path).

create table public.render_comment (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  project_id uuid not null,
  render_id uuid not null references public.render (id) on delete cascade,
  pin_xy double precision[] not null
    check (cardinality(pin_xy) = 2 and array_position(pin_xy, null) is null
      and pin_xy[1] between 0 and 1 and pin_xy[2] between 0 and 1),
  kind text not null check (kind in ('internal', 'client')),
  author_user_id uuid references public.app_user (id) on delete set null,
  client_name text check (client_name is null or char_length(client_name) between 1 and 120),
  text text not null check (char_length(text) between 1 and 4000),
  resolved boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (project_id, tenant_id) references public.project (id, tenant_id) on delete cascade,
  -- Author is a user or a client, never both (Settled "render_comment author"); a client comment names the client.
  constraint render_comment_author check (
    (kind = 'internal' and client_name is null) or (kind = 'client' and client_name is not null and author_user_id is null))
);

create index render_comment_tenant_id_idx on public.render_comment (tenant_id);
create index render_comment_project_id_idx on public.render_comment (project_id);
create index render_comment_render_id_idx on public.render_comment (render_id, created_at);
create index render_comment_author_user_id_idx on public.render_comment (author_user_id);

alter table public.render_comment enable row level security;

create policy render_comment_select on public.render_comment
  for select to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

create policy render_comment_api_gate on public.render_comment as restrictive for all to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));

grant select, insert, update, delete on public.render_comment to authenticated;
grant select, insert, update, delete on public.render_comment to service_role;

comment on table public.render_comment is 'Data model entity: render_comment (03c Tables render_comment; EZD-1101)';

create trigger render_comment_set_updated_at
  before update on public.render_comment
  for each row execute function public.set_updated_at();
