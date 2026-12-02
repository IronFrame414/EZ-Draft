-- EZD-903 (S11 Decisions 2 "Alignment"; S11 "Aligned readout"; vault/build/assumptions/EZD-903.md Settled "What
-- two-point align is", "Who may align, lock, undo", "Floor"): where an architect reference sits on the model.
-- 1. reference_drawing.alignment: null (not aligned: the file's inches are plan inches) or
--    { method: 'two_point' | 'one_point', offset_x, offset_y (plan inches), rotation_deg (counter-clockwise, in
--    (-180, 180]), residual_in (>= 0, the leftover |T(P2) - M2| of a two-point align; 0 for one point) }. A file point
--    p goes to the plan at R(rotation_deg) * p + (offset_x, offset_y).
-- 2. reference_drawing.floor_id: the model floor the reference draws on (null: whichever floor the plan shows, as
--    before this migration; EZD-901b assumptions "Which floor the reference draws on").
-- 3. public.set_reference_alignment: the one member write path, for members with Upload references who can see the
--    project. It writes these two columns only. Not on the undo stack and no edit lock (the reference is not model
--    data). No money fields (03b rule 2).

alter table public.reference_drawing
  add column alignment jsonb,
  add column floor_id text check (floor_id is null or char_length(floor_id) between 1 and 64),
  add constraint reference_drawing_alignment_shape check (
    alignment is null
    or (
      jsonb_typeof(alignment) = 'object'
      and alignment ->> 'method' in ('two_point', 'one_point')
      and jsonb_typeof(alignment -> 'offset_x') = 'number'
      and jsonb_typeof(alignment -> 'offset_y') = 'number'
      and jsonb_typeof(alignment -> 'rotation_deg') = 'number'
      and jsonb_typeof(alignment -> 'residual_in') = 'number'
      and (alignment ->> 'rotation_deg')::numeric > -180
      and (alignment ->> 'rotation_deg')::numeric <= 180
      and (alignment ->> 'residual_in')::numeric >= 0
      and abs((alignment ->> 'offset_x')::numeric) <= 1000000
      and abs((alignment ->> 'offset_y')::numeric) <= 1000000
      and (alignment - array['method', 'offset_x', 'offset_y', 'rotation_deg', 'residual_in']) = '{}'::jsonb
    )
  );

comment on column public.reference_drawing.alignment is 'EZD-903: where the reference sits on the model (null: not aligned)';
comment on column public.reference_drawing.floor_id is 'EZD-903: the model floor the reference draws on (null: any)';

create function public.set_reference_alignment(p_project uuid, p_reference uuid, p_alignment jsonb, p_floor text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_user uuid;
  v_membership uuid;
  v_project uuid;
begin
  perform private.require_api_gate();

  v_tenant := private.tenant_id();
  v_user := private.app_user_id();
  v_membership := nullif(auth.jwt() ->> 'membership_id', '')::uuid;
  if v_tenant is null or v_user is null or v_membership is null then
    raise exception 'permission_denied' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.user_permission up
    where up.membership_id = v_membership
      and up.tenant_id = v_tenant
      and up.permission_key = 'upload_references'
      and up.granted
  ) then
    raise exception 'permission_denied' using errcode = '42501';
  end if;

  select r.project_id into v_project
    from public.reference_drawing r
    where r.id = p_reference and r.tenant_id = v_tenant and r.project_id = p_project;
  if v_project is null or not private.can_see_project(v_project) then
    raise exception 'reference_not_found' using errcode = 'P0002';
  end if;

  update public.reference_drawing r
    set alignment = p_alignment, floor_id = p_floor
    where r.id = p_reference and r.tenant_id = v_tenant;
exception
  when check_violation then
    raise exception 'invalid_input' using errcode = '22023';
end
$$;

revoke all on function public.set_reference_alignment(uuid, uuid, jsonb, text) from public, anon, service_role;
grant execute on function public.set_reference_alignment(uuid, uuid, jsonb, text) to authenticated;
