-- EZD-2117 (S09 Controls "Spec sheet PDF is a file upload", "Texture/photo for rendering"; S09 Decision 9 "A
-- Texture/photo field allows upload of a different one"; 03c catalog_item spec_sheet_path, texture_path, thumb_path;
-- vault/build/assumptions/EZD-1605.md Settled "Spec sheet PDF storage": "The media bucket, widened to application/pdf
-- with the SOURCE_MAX_BYTES limit for PDFs (images keep 4,000,000 bytes); server-only write"; AC-EZD-2117-1..4).
--
-- Files live in the company catalog folder, one folder per item, a new name on every upload:
--   media/<tenant_id>/tenant/catalog/items/<catalog_item_id>/<uuid>.pdf          the spec sheet
--   media/<tenant_id>/tenant/catalog/items/<catalog_item_id>/<uuid>-thumb.webp   the card's 256 px thumbnail
--   media/<tenant_id>/tenant/catalog/items/<catalog_item_id>/<uuid>-texture.webp the 3D texture (1024 px)
-- Every member of the company reads tenant-level media (storage_media_select, EZD-132); no update or delete policy, so
-- nothing there is replaced, moved or removed by a member.

-- 1. The bucket. One size limit per bucket: it rises to SOURCE_MAX_BYTES for spec sheets, and the trigger below keeps
-- every other media object at 4,000,000 bytes (the old bucket limit, Q-0512 (a)) and every PDF inside the catalog.
update storage.buckets
set file_size_limit = 52428800,
    allowed_mime_types = array['image/png', 'image/jpeg', 'image/svg+xml', 'image/webp', 'application/pdf']
where id = 'media';

create function private.media_object_limits()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_type text; v_size text;
begin
  if new.bucket_id is distinct from 'media' then return new; end if;
  v_type := new.metadata ->> 'mimetype';
  v_size := new.metadata ->> 'size';
  if v_type = 'application/pdf' then
    if new.name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/tenant/catalog/items/' then
      raise exception 'media_object_refused' using errcode = 'P0001';
    end if;
  elsif v_size ~ '^[0-9]+$' and v_size::numeric > 4000000 then
    raise exception 'media_object_too_large' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function private.media_object_limits() from public;
create trigger media_object_limits
  before insert or update on storage.objects
  for each row execute function private.media_object_limits();

-- 2. Who may put a file in an item's folder: the caller's company, their own Edit catalog switch (read live, as K2),
-- and a listed (not deleted) item of their company that they can see. A spec sheet enters only through an upload URL
-- the server signs; the two pictures only through the server's own upload (it makes them from the chosen photo).
create function private.catalog_item_file_allowed(p_item uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_tenant uuid; v_membership uuid; v_project uuid; v_found boolean;
begin
  v_tenant := private.tenant_id();
  v_membership := nullif(auth.jwt() ->> 'membership_id', '')::uuid;
  if v_tenant is null or v_membership is null or p_item is null then return false; end if;
  if not exists (select 1 from public.user_permission up
      where up.membership_id = v_membership and up.tenant_id = v_tenant
        and up.permission_key = 'edit_catalog' and up.granted) then
    return false;
  end if;
  select true, c.project_id into v_found, v_project
  from public.catalog_item c
  where c.id = p_item and c.tenant_id = v_tenant and c.deleted_at is null;
  if v_found is null then return false; end if;
  return v_project is null or private.can_see_project(v_project);
end $$;
revoke all on function private.catalog_item_file_allowed(uuid) from public;

create function private.catalog_file_upload_allowed(p_name text, p_operation text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_parts text[]; v_uuid constant text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
begin
  if p_name is null then return false; end if;
  if p_operation = 'storage.object.sign_upload_url' then
    if p_name !~ ('^' || v_uuid || '/tenant/catalog/items/' || v_uuid || '/' || v_uuid || '\.pdf$') then return false; end if;
  elsif p_operation = 'storage.object.upload' then
    if p_name !~ ('^' || v_uuid || '/tenant/catalog/items/' || v_uuid || '/' || v_uuid || '-(thumb|texture)\.webp$') then
      return false;
    end if;
  else
    return false;
  end if;
  v_parts := string_to_array(p_name, '/');
  if v_parts[1] is distinct from private.tenant_id()::text then return false; end if;
  return private.catalog_item_file_allowed(v_parts[5]::uuid);
end $$;
revoke all on function private.catalog_file_upload_allowed(text, text) from public;
grant execute on function private.catalog_file_upload_allowed(text, text) to authenticated;

create policy storage_media_catalog_file_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'media'
    and (select private.storage_request_from_server())
    and private.catalog_file_upload_allowed(name, current_setting('storage.operation', true))
  );

-- 3. Pointing the item at an uploaded spec sheet: the caller's own upload in that item's folder, a PDF of 1 to
-- 52,428,800 bytes (SOURCE_MAX_BYTES). Answers the path; P0002 catalog_item_not_found, P0001 spec_sheet_invalid.
create function public.set_catalog_spec_sheet(p_item uuid, p_path text)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare v_meta jsonb; v_owner text; v_size text;
begin
  perform private.require_api_gate();
  if not private.catalog_item_file_allowed(p_item) then
    raise exception 'catalog_item_not_found' using errcode = 'P0002';
  end if;
  if p_path is null
    or p_path !~ ('^' || private.tenant_id()::text || '/tenant/catalog/items/' || p_item::text
      || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$') then
    raise exception 'spec_sheet_invalid' using errcode = 'P0001';
  end if;
  begin
    select o.metadata, o.owner_id into strict v_meta, v_owner
    from storage.objects o where o.bucket_id = 'media' and o.name = p_path;
  exception when no_data_found or too_many_rows then
    raise exception 'spec_sheet_invalid' using errcode = 'P0001';
  end;
  v_size := v_meta ->> 'size';
  if coalesce(v_meta ->> 'mimetype', '') <> 'application/pdf'
    or v_size is null or v_size !~ '^[0-9]{1,10}$'
    or v_size::bigint < 1 or v_size::bigint > 52428800
    or v_owner is distinct from auth.uid()::text then
    raise exception 'spec_sheet_invalid' using errcode = 'P0001';
  end if;
  update public.catalog_item c set spec_sheet_path = p_path where c.id = p_item;
  return p_path;
end $$;
revoke all on function public.set_catalog_spec_sheet(uuid, text) from public, anon, service_role;
grant execute on function public.set_catalog_spec_sheet(uuid, text) to authenticated;
