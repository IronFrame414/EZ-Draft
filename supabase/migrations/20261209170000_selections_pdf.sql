-- EZD-1212 (W10 step 4; 08 Exports "Selections PDF · Send to client"; AC-EZD-1212-1; vault/build/assumptions/
-- EZD-1212.md Settled rows "Who downloads, and the Q-0209 box", "How and when the PDF is made"): the branded selections
-- PDF of an approved client send.
--
-- 1. private.queue_selections_pdf(): when a selection_set row is written (approve_selection_set, one per approved
--    send), an `export` job is queued for the send's project with payload { selections: { sentPackageId } }. The job
--    (server/jobs/handlers/selections-pdf.ts) writes the PDF once to exports/<tenant>/<project>/selections/<send>.pdf.
-- 2. public.client_selections_pdf(token hash), anon only: the same live-link filters as client_page. For an approved
--    send it answers { tenantId, projectId, sentPackageId } and the file name's parts (projectName, versionNo, revNo;
--    private.selections_pdf_label); the server signs that one file with the secret key. Otherwise null.
-- 3. public.project_selections_pdf(project), authenticated only: the newest approved client send of a project the
--    caller can see, as { sentPackageId, approvedAt } with the same name parts, or { sentPackageId: null } when none; null out of reach. The
--    route checks Send to client.
-- 4. storage_exports_selections_select: a member with Send to client who can see the project (the company folder,
--    then all projects or a listed one, as the sources and media policies; the permission as the field pack policy)
--    reads its selections PDFs (the folder
--    <tenant>/<project>/selections/, file <uuid>.pdf), so the member's own session signs the download. The approvals/
--    folder (signature images) stays closed.

-- 1. Queue the PDF at approval.
create function private.queue_selections_pdf()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, run_after)
  values (new.tenant_id, new.project_id, 'export',
    jsonb_build_object('selections', jsonb_build_object('sentPackageId', new.sent_package_id)), 'queued', 3, now());
  return null;
end
$$;
revoke all on function private.queue_selections_pdf() from public;

create trigger selection_set_queue_pdf
  after insert on public.selection_set
  for each row execute function private.queue_selections_pdf();

-- The file's saved name parts: the project name and the send's version label (Version N, or Rev N for a client send
-- numbered after Rev 0, as client_page).
create function private.selections_pdf_label(p_send public.sent_package)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'projectName', (select p.name from public.project p where p.id = p_send.project_id and p.tenant_id = p_send.tenant_id),
    'versionNo', (select m.version_no from public.model_version m
      where m.id = p_send.model_version_id and m.tenant_id = p_send.tenant_id),
    'revNo', (select max(r.rev_no) from public.permit_revision r
      where r.model_version_id = p_send.model_version_id and r.project_id = p_send.project_id and r.sent_to = 'client'));
$$;
revoke all on function private.selections_pdf_label(public.sent_package) from public, anon, authenticated;

-- 2. The client's download: which file, for an approved send behind a live link.
create function public.client_selections_pdf(p_token_hash text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.sent_package;
begin
  perform private.require_api_gate();

  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    return null;
  end if;

  select * into v_row from public.sent_package s
  where s.token_hash = p_token_hash and s.revoked_at is null and s.expires_at > now()
    and s.kind = 'client'
    and private.billing_mode(s.tenant_id) <> 'locked';
  if not found then
    return null;
  end if;

  if not exists (select 1 from public.project p where p.id = v_row.project_id and p.tenant_id = v_row.tenant_id) then
    return null;
  end if;

  if not exists (select 1 from public.selection_set ss
    where ss.sent_package_id = v_row.id and ss.tenant_id = v_row.tenant_id) then
    return null;
  end if;

  return jsonb_build_object('tenantId', v_row.tenant_id, 'projectId', v_row.project_id, 'sentPackageId', v_row.id)
    || private.selections_pdf_label(v_row);
end
$$;

revoke all on function public.client_selections_pdf(text) from public, anon, authenticated, service_role;
grant execute on function public.client_selections_pdf(text) to anon;

-- 3. The contractor's download: the project's newest approved client send.
create function public.project_selections_pdf(p_project uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := private.tenant_id();
  v_send uuid;
  v_at timestamptz;
begin
  perform private.require_api_gate();
  if v_tenant is null or p_project is null then
    return null;
  end if;
  if not exists (select 1 from public.project p where p.id = p_project and p.tenant_id = v_tenant)
    or not private.can_see_project(p_project) then
    return null;
  end if;
  select ss.sent_package_id, ss.approved_at into v_send, v_at
  from public.selection_set ss
  where ss.tenant_id = v_tenant and ss.project_id = p_project
  order by ss.approved_at desc, ss.id desc
  limit 1;
  if v_send is null then
    return jsonb_build_object('sentPackageId', null);
  end if;
  return jsonb_build_object('sentPackageId', v_send, 'approvedAt', v_at)
    || (select private.selections_pdf_label(sp) from public.sent_package sp where sp.id = v_send);
end
$$;

revoke all on function public.project_selections_pdf(uuid) from public, anon, authenticated, service_role;
grant execute on function public.project_selections_pdf(uuid) to authenticated;

-- 4. Members read the project's selections PDFs.
create policy storage_exports_selections_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'exports'
    and (storage.foldername(name))[1] = (select private.tenant_id())::text
    and (storage.foldername(name))[3] = 'selections'
    and array_length(storage.foldername(name), 1) = 3
    and storage.filename(name) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$'
    and ((select private.all_projects())
      or (storage.foldername(name))[2] = any ((select private.listed_project_ids())::text[]))
    and exists (
      select 1 from public.user_permission up
      where up.membership_id = nullif(auth.jwt() ->> 'membership_id', '')::uuid
        and up.tenant_id = (select private.tenant_id())
        and up.permission_key = 'send_to_client'
        and up.granted)
  );
