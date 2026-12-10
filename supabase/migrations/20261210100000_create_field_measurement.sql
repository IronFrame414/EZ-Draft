-- EZD-1407 (S17 Controls "Send measurement: Sends the field-verified measurement (object, points, value, drawing
-- value, optional photo and note) to the office ... Model changes only after office approval. Queued offline";
-- "Flag conflict to office: Creates a conflict flag (field differs from drawing) with location, measurement,
-- optional photo and note; notifies office. Queued offline"; Permissions "Flag conflict to office: Flag conflict.
-- Send measurement: Send field measurement"; Validation "Field measurements never change the model until approved";
-- Decisions 2, 3, 5; 07 field.conflict_flagged, field.measurement_submitted; AC-EZD-1407-1 "A flagged conflict
-- notifies the office"; AC-EZD-1407-2 "a sent measurement does not change the model";
-- vault/build/assumptions/EZD-1407.md Settled rows).
--
-- 1. field_measurement: one measurement a phone sent, pending until the office approves or rejects it (EZD-1413).
-- 2. field_pin: one pin on the plan. This ticket writes conflict pins; EZD-1410 adds note pins.
-- 3. Send measurement is the measurement field action (EZD-1402; Send field measurement) and Flag conflict is a new
--    field action kind conflict_flag (Flag conflict). Their ops are { issueId, roomId, objectId, a, b, measured,
--    drawing, note } with an optional photo. When sync_field_action records one, the trigger in 20261210100002_field_measure_actions.sql applies it in
--    the same transaction: the row is written, a review item is opened (sources field_measure and field_conflict)
--    and the office is notified. A resend of the same action is answered `duplicate` before any insert, so the
--    office is notified once. Ops that are not a measurement are refused (22023) and nothing is recorded.
--    Nothing here writes model_object or model_version.
--
-- The office: Send measurement notifies active members, other than the sender, who hold Approve field measurements
-- (kind field_measurements_received); Flag conflict notifies those who hold Edit model (kind field_conflict).
-- create_notification applies project scope and each person's settings.
--
-- Members read the rows of projects in their scope (EZD-006 template). Rows are written only by the trigger (no
-- insert, update or delete policy, so RLS refuses member writes). No money fields. Lengths are inches; points are
-- model coordinates in inches (y up), as the pack's measure targets.

-- A point { x, y } of two finite numbers inside the model's reach.
create function private.field_point_ok(p jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
begin
  return coalesce(
    jsonb_typeof(p) = 'object'
    and jsonb_typeof(p -> 'x') = 'number' and jsonb_typeof(p -> 'y') = 'number'
    and abs((p ->> 'x')::numeric) <= 1000000 and abs((p ->> 'y')::numeric) <= 1000000
    and (p - 'x' - 'y') = '{}'::jsonb,
    false);
end $$;
revoke all on function private.field_point_ok(jsonb) from public;

create table public.field_measurement (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  project_id uuid not null,
  object_id uuid,
  room_id uuid,
  point_a jsonb not null check (jsonb_typeof(point_a) = 'object' and jsonb_typeof(point_a -> 'x') = 'number' and jsonb_typeof(point_a -> 'y') = 'number'),
  point_b jsonb not null check (jsonb_typeof(point_b) = 'object' and jsonb_typeof(point_b -> 'x') = 'number' and jsonb_typeof(point_b -> 'y') = 'number'),
  measured_value numeric not null check (measured_value > 0 and measured_value <= 100000),
  drawing_value numeric not null check (drawing_value >= 0 and drawing_value <= 100000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  photo_path text,
  note text check (char_length(note) between 1 and 1000),
  submitted_by uuid references public.app_user (id) on delete set null,
  submitted_at timestamptz not null,
  base_version_id uuid references public.model_version (id) on delete set null,
  field_pack_issue_id uuid references public.field_pack_issue (id) on delete set null,
  change_id uuid unique references public.offline_change (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (project_id, tenant_id) references public.project (id, tenant_id) on delete cascade
);

create index field_measurement_tenant_id_idx on public.field_measurement (tenant_id);
create index field_measurement_project_idx on public.field_measurement (project_id, submitted_at desc);
create index field_measurement_submitted_by_idx on public.field_measurement (submitted_by)
  where submitted_by is not null;
create index field_measurement_base_version_idx on public.field_measurement (base_version_id)
  where base_version_id is not null;
create index field_measurement_issue_idx on public.field_measurement (field_pack_issue_id)
  where field_pack_issue_id is not null;

alter table public.field_measurement enable row level security;

create policy field_measurement_select on public.field_measurement for select to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

create policy field_measurement_api_gate on public.field_measurement as restrictive for all to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));

-- The standard grant (EZD-006 Step 6); with no insert, update or delete policy RLS refuses every member write.
grant select, insert, update, delete on public.field_measurement to authenticated;
grant select, insert, update, delete on public.field_measurement to service_role;

comment on table public.field_measurement is 'Data model entity: field_measurement (03c; EZD-1407)';
