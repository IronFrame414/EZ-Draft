-- EZD-1110 (AC-EZD-1110-1 "A finished photoreal render sends an in-app and email notification."; S08 States "Render
-- finished: notification (in-app and email for photoreal); row status Needs review", "Render failed: row shows error
-- and Retry; not counted against the allowance"; S08 Events emitted "render.completed (new), render.failed (new)",
-- "Notification photoreal render finished"; vault/build/assumptions/EZD-1110.md Settled "Who is notified, for which
-- tier", "Review pill"; Q-0393).
--
-- One trigger on public.render, after every way a render finishes, with no session (the render job and the local
-- worker's /complete write with the secret key; the extra images of one answer are inserted already Needs review):
-- 1. A render that becomes Needs review (running -> needs_review, or an extra image inserted needs_review):
--    - opens a review item of the render_approval source (the "N to review" pill; EZD-1114 resolves it);
--    - writes render.completed to the event log, as the system (no actor, no ip);
--    - for Photoreal only, on the requested render's own move (not each extra image of the same Generate), notifies
--      the requester (created_by) through private.create_notification: in-app and email per that person's settings,
--      dropped when they are no longer an active member or the project is outside their scope.
-- 2. A pending or running render that fails writes render.failed (the error code, never charged: job_render_failed).
-- The trigger function is definer code no API role may execute.

create function private.render_finished()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'needs_review' and (tg_op = 'INSERT' or old.status in ('pending', 'running')) then
    perform private.add_review_item(new.project_id, 'render_approval', new.id::text);
    perform private.write_event_log_as('render.completed', new.tenant_id, null, 'project', new.project_id,
      jsonb_build_object('renderId', new.id, 'renderNo', new.render_no, 'tier', new.tier), null);
    if tg_op = 'UPDATE' and new.tier = 'photoreal' and new.created_by is not null then
      perform private.create_notification(new.tenant_id, new.created_by, 'render_finished', new.project_id,
        '{}'::jsonb, '/projects/' || new.project_id::text);
    end if;
  elsif tg_op = 'UPDATE' and new.status = 'failed' and old.status in ('pending', 'running') then
    perform private.write_event_log_as('render.failed', new.tenant_id, null, 'project', new.project_id,
      jsonb_build_object('renderId', new.id, 'renderNo', new.render_no, 'tier', new.tier, 'error', new.error_text),
      null);
  end if;
  return null;
end
$$;
revoke all on function private.render_finished() from public;

create trigger render_finished_update
  after update of status on public.render
  for each row
  when (old.status is distinct from new.status)
  execute function private.render_finished();

create trigger render_finished_insert
  after insert on public.render
  for each row
  when (new.status = 'needs_review')
  execute function private.render_finished();
