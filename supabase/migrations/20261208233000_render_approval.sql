-- EZD-1114 (AC-EZD-1114-1 "An approved but not client-ready render is not returned by the client-visible render query
-- used by EZD-1203."; S08b Controls Approve "Step 1: marks the render approved", Mark client-ready "Step 2: the render
-- can appear on the share link and selections PDF ... Disabled while a 'Model changed' choice is pending", Reject
-- "Marks the render rejected; stays hidden", Hide from client "Removes a client-ready render from the client page";
-- S08b Permissions "Approve, Reject: Approve renders. Mark client-ready, Hide from client: Mark client-ready"; S08b
-- Events emitted "render.approved (new), render.rejected (new), render.client_ready (new), render.hidden_from_client
-- (new)"; S08b Decision 9; 13a R24 #20; vault/build/assumptions/EZD-1114.md Settled "Status moves").
--
-- public.set_render_approval(p_render, p_action) is the one write path for the two-step approval (RLS has no member
-- write policy on render). One transaction:
-- 1. the caller: API gate, claims, the render in the caller's company and project scope (else P0002), and the
--    caller's own switch for the action, read live (approve, reject: approve_renders; client_ready, hide:
--    mark_client_ready; else 42501);
-- 2. the move (else 22023 render_status_move):
--    approve       needs_review -> approved      sets approved_by/at, resolves the render_approval review item
--    reject        needs_review -> rejected      resolves the render_approval review item; final for this version
--    client_ready  approved or hidden -> client_ready, refused while model_changed is set (22023
--                  render_model_changed); sets client_ready_by/at
--    hide          client_ready -> hidden
-- 3. the event (render.approved, render.rejected, render.client_ready, render.hidden_from_client) to the event log.
-- Answers { render_id, status, approved_at, approved_by_name, client_ready_at, client_ready_by_name } (S08b Data shown
-- "Approval status (approved by, client-ready by)").

create function public.set_render_approval(p_render uuid, p_action text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_membership uuid;
  v_user uuid;
  v_row public.render;
  v_key text;
  v_payload jsonb;
begin
  perform private.require_api_gate();
  v_tenant := private.tenant_id();
  v_user := private.app_user_id();
  v_membership := nullif(auth.jwt() ->> 'membership_id', '')::uuid;
  if v_tenant is null or v_user is null or v_membership is null then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  if p_action is null or p_action not in ('approve', 'reject', 'client_ready', 'hide') then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if p_render is null then
    raise exception 'render_not_found' using errcode = 'P0002';
  end if;
  select * into v_row from public.render r where r.id = p_render and r.tenant_id = v_tenant for update;
  if not found or not private.can_see_project(v_row.project_id) then
    raise exception 'render_not_found' using errcode = 'P0002';
  end if;
  v_key := case when p_action in ('approve', 'reject') then 'approve_renders' else 'mark_client_ready' end;
  if not exists (
    select 1 from public.user_permission up
    where up.membership_id = v_membership
      and up.tenant_id = v_tenant
      and up.permission_key = v_key
      and up.granted
  ) then
    raise exception 'permission_denied' using errcode = '42501';
  end if;

  v_payload := jsonb_build_object('renderId', v_row.id, 'renderNo', v_row.render_no, 'from', v_row.status);

  if p_action = 'approve' then
    if v_row.status <> 'needs_review' then
      raise exception 'render_status_move' using errcode = '22023';
    end if;
    update public.render set status = 'approved', approved_by = v_user, approved_at = now() where id = p_render;
    perform private.resolve_review_item(v_row.project_id, 'render_approval', v_row.id::text);
    perform private.write_event_log('render.approved', 'project', v_row.project_id, v_payload, null);
  elsif p_action = 'reject' then
    if v_row.status <> 'needs_review' then
      raise exception 'render_status_move' using errcode = '22023';
    end if;
    update public.render set status = 'rejected' where id = p_render;
    perform private.resolve_review_item(v_row.project_id, 'render_approval', v_row.id::text);
    perform private.write_event_log('render.rejected', 'project', v_row.project_id, v_payload, null);
  elsif p_action = 'client_ready' then
    if v_row.status not in ('approved', 'hidden') then
      raise exception 'render_status_move' using errcode = '22023';
    end if;
    if v_row.model_changed then
      raise exception 'render_model_changed' using errcode = '22023';
    end if;
    update public.render set status = 'client_ready', client_ready_by = v_user, client_ready_at = now()
    where id = p_render;
    perform private.write_event_log('render.client_ready', 'project', v_row.project_id, v_payload, null);
  else
    if v_row.status <> 'client_ready' then
      raise exception 'render_status_move' using errcode = '22023';
    end if;
    update public.render set status = 'hidden' where id = p_render;
    perform private.write_event_log('render.hidden_from_client', 'project', v_row.project_id, v_payload, null);
  end if;

  select * into v_row from public.render r where r.id = p_render;
  return jsonb_build_object('render_id', v_row.id, 'status', v_row.status,
    'approved_at', v_row.approved_at,
    'approved_by_name', (select u.name from public.app_user u where u.id = v_row.approved_by),
    'client_ready_at', v_row.client_ready_at,
    'client_ready_by_name', (select u.name from public.app_user u where u.id = v_row.client_ready_by));
end
$$;
revoke all on function public.set_render_approval(uuid, text) from public, anon, service_role;
grant execute on function public.set_render_approval(uuid, text) to authenticated;
