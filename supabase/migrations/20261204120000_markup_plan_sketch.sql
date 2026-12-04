-- EZD-2037 (Q-0916 "916 A"; S03 Sketch "Freehand pen on a markup layer"; 03c Tables markup "target ... plan",
-- "Never alters the target"; AC-EZD-2037-1..4; vault/build/assumptions/EZD-2037.md): Sketch strokes are saved with the
-- project on the markup layer.
-- 1. markup.kind gains 'sketch'. A sketch row has target 'plan' and target_id the floor it was drawn on (the floor's
--    model_object object_id), geometry { shape } with the cleaned shape (line, arc, circle, rectangle) or the raw
--    stroke, in the plan's model inches. No text, no number, no linked object: a sketch never changes a model object.
-- 2. public.add_plan_sketch: Add markup, the project scope and the edit lock at the epoch sent (the rule EZD-907 applies
--    to clouds, arrows, text and dims: anyone else, or a moved epoch, answers stale_lock_epoch). The floor must be a
--    floor of the project that is not deleted.
-- Delete is EZD-907's delete_markup unchanged: a sketch is not a comment, so it needs Add markup and the lock.
-- Reads are the markup select policy (EZD-006 scope) and the API gate, unchanged. No event is written (S11 lists
-- none for markup). No money fields (03b rule 2).

alter table public.markup drop constraint markup_kind_check;
alter table public.markup add constraint markup_kind_check
  check (kind in ('cloud', 'comment', 'arrow', 'dim', 'text', 'cabinet_tag', 'sketch'));

-- A sketch is drawn on the plan and nothing else is (this ticket); a sketch has no text.
alter table public.markup add constraint markup_sketch_shape
  check ((kind = 'sketch') = (target = 'plan') and (kind <> 'sketch' or text is null));

-- Answers { status: 'ok', id } or { status: 'stale_lock_epoch' }. Raises 42501 (no Add markup), P0002 (project or
-- floor not found) or 22023 (a bad shape).
create function public.add_plan_sketch(
  p_project uuid,
  p_floor uuid,
  p_geometry jsonb,
  p_lock_epoch bigint
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_user uuid;
  v_id uuid;
begin
  perform private.require_api_gate();
  select c.tenant_id, c.app_user_id into v_tenant, v_user from private.markup_caller(p_project, 'add_markup') c;

  if p_geometry is null or jsonb_typeof(p_geometry) <> 'object'
    or jsonb_typeof(p_geometry -> 'shape') is distinct from 'object'
    or (p_geometry -> 'shape' ->> 'kind') is null
    or (p_geometry -> 'shape' ->> 'kind') not in ('line', 'arc', 'circle', 'rectangle', 'raw')
  then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  if p_floor is null or not exists (
    select 1 from public.model_object o
    where o.project_id = p_project and o.object_id = p_floor and o.tenant_id = v_tenant
      and o.type = 'floor' and not o.deleted
  ) then
    raise exception 'floor_not_found' using errcode = 'P0002';
  end if;

  if not private.markup_holds_lock(p_project, v_tenant, v_user, p_lock_epoch) then
    return jsonb_build_object('status', 'stale_lock_epoch');
  end if;

  insert into public.markup (tenant_id, project_id, target, target_id, kind, geometry, text, number, author_app_user_id)
  values (v_tenant, p_project, 'plan', p_floor, 'sketch', p_geometry, null, null, v_user)
  returning id into v_id;

  return jsonb_build_object('status', 'ok', 'id', v_id);
exception
  when check_violation then
    raise exception 'invalid_input' using errcode = '22023';
end
$$;

revoke all on function public.add_plan_sketch(uuid, uuid, jsonb, bigint) from public, anon, service_role;
grant execute on function public.add_plan_sketch(uuid, uuid, jsonb, bigint) to authenticated;
