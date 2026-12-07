-- EZD-1106 (S08 Controls "Site photo drop zone / browse": "Upload JPG or HEIC. The photo fixes the angle. Any render
-- permission. Stores a source_file (photo)"; S08 Decision 12; vault/build/assumptions/EZD-1106.md Settled "HEIC
-- display copy": the browser decodes the photo (HEIC with heic-to in a Web Worker) and uploads a JPEG beside the
-- unchanged original; a background job re-encodes it with sharp to at most 2048 px long edge into
-- media/<tenant>/<project>/photo/<source_file_id>.jpg).
--
-- 1. job.kind gains site_photo_display (the newest job_kind_check is 20261207140000_takeoff_snapshot.sql).
-- 2. The browser's JPEG goes to media/<tenant>/<project>/photo/<source_file_id>.upload.jpg, only through an upload URL
--    the server signs (as the plan thumbnails, 20261111120000), only for a photo source_file of that project the signer
--    started, and only while the signer's own run_fast_renders, run_standard_renders or run_photoreal_renders switch is
--    granted (read live, as private.render_caller). No update or delete policy: the upload is written once; the job
--    (secret key) writes <source_file_id>.jpg and removes the upload. Reads are the existing scope-only
--    storage_media_select.

-- 1. The job kind.
alter table public.job
  drop constraint job_kind_check,
  add constraint job_kind_check check (
    kind in ('import', 'export', 'render', 'ai_read', 'thumbnail', 'diff', 'cleanup', 'test', 'notification_email',
      'project_purge', 'field_task_draft', 'reference_convert', 'client_sheet_images', 'billing_seat_sync',
      'takeoff_snapshot', 'site_photo_display')
  );

-- 2. The browser's display upload.
create function private.site_photo_upload_allowed(p_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  v_parts text[];
  v_tenant uuid;
  v_user uuid;
  v_membership uuid;
begin
  if p_name is null or p_name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/photo/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.upload\.jpg$' then
    return false;
  end if;
  v_tenant := private.tenant_id();
  v_user := private.app_user_id();
  v_membership := nullif(auth.jwt() ->> 'membership_id', '')::uuid;
  if v_tenant is null or v_user is null or v_membership is null then return false; end if;
  v_parts := string_to_array(p_name, '/');
  if v_parts[1] is distinct from v_tenant::text then return false; end if;
  if not exists (
    select 1 from public.user_permission up
    where up.membership_id = v_membership and up.tenant_id = v_tenant
      and up.permission_key in ('run_fast_renders', 'run_standard_renders', 'run_photoreal_renders')
      and up.granted
  ) then
    return false;
  end if;
  if not private.can_see_project(v_parts[2]::uuid) then return false; end if;
  return exists (
    select 1 from public.source_file f
    where f.id = left(v_parts[4], 36)::uuid
      and f.tenant_id = v_tenant
      and f.project_id = v_parts[2]::uuid
      and f.kind = 'photo'
      and f.uploaded_by = v_user
  );
end $$;
revoke all on function private.site_photo_upload_allowed(text) from public;
grant execute on function private.site_photo_upload_allowed(text) to authenticated;

create policy storage_media_site_photo_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'media'
    and (select private.storage_request_from_server())
    and current_setting('storage.operation', true) = 'storage.object.sign_upload_url'
    and private.site_photo_upload_allowed(name)
  );
