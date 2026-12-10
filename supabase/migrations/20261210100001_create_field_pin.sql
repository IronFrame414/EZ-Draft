-- EZD-1407 (S17 Flag conflict to office; vault/build/assumptions/EZD-1407.md Settled "field_pin columns"): one pin on
-- the plan. This ticket writes conflict pins (20261210100002_field_measure_actions.sql); EZD-1410 adds note pins.
-- Members read the rows of projects in their scope (EZD-006 template); rows are written only by the trigger (no
-- insert, update or delete policy). No money fields. Lengths are inches; xy is model coordinates in inches (y up).
-- created_by and created_at are the pin's "by" and "at" (07 field.conflict_flagged).
create table public.field_pin (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  project_id uuid not null,
  xy jsonb not null check (jsonb_typeof(xy) = 'object' and jsonb_typeof(xy -> 'x') = 'number' and jsonb_typeof(xy -> 'y') = 'number'),
  room_id uuid,
  object_id uuid,
  kind text not null check (kind in ('note', 'conflict')),
  photo_path text,
  note text check (char_length(note) between 1 and 1000),
  measured numeric check (measured > 0 and measured <= 100000),
  drawing numeric check (drawing >= 0 and drawing <= 100000),
  delta numeric,
  created_by uuid references public.app_user (id) on delete set null,
  created_at timestamptz not null,
  status text not null default 'open' check (status in ('open', 'resolved')),
  base_version_id uuid references public.model_version (id) on delete set null,
  field_pack_issue_id uuid references public.field_pack_issue (id) on delete set null,
  change_id uuid unique references public.offline_change (id) on delete set null,
  foreign key (project_id, tenant_id) references public.project (id, tenant_id) on delete cascade,
  -- A conflict carries its measurement.
  constraint field_pin_conflict_check check (
    kind <> 'conflict' or (measured is not null and drawing is not null and delta is not null))
);

create index field_pin_tenant_id_idx on public.field_pin (tenant_id);
create index field_pin_project_idx on public.field_pin (project_id, created_at desc);
create index field_pin_created_by_idx on public.field_pin (created_by) where created_by is not null;
create index field_pin_base_version_idx on public.field_pin (base_version_id) where base_version_id is not null;
create index field_pin_issue_idx on public.field_pin (field_pack_issue_id) where field_pack_issue_id is not null;

alter table public.field_pin enable row level security;

create policy field_pin_select on public.field_pin for select to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

create policy field_pin_api_gate on public.field_pin as restrictive for all to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));

grant select, insert, update, delete on public.field_pin to authenticated;
grant select, insert, update, delete on public.field_pin to service_role;

comment on table public.field_pin is 'Data model entity: field_pin (03c; EZD-1407)';
