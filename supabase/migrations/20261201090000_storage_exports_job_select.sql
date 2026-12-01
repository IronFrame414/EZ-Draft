-- EZD-721 (header Export menu; 08 Exports "Permit set"; CLAUDE.md rule 4): the files of an export job open to the
-- member who started it, so GET /api/projects/[id]/exports?job= can sign them for download with the member's own
-- session. The folder is <tenant>/<project>/<job>/ (server/jobs/handlers/pdf-export.ts pdfExportDir). The job must be
-- an export the member can see under job's own RLS (their company; a listed member's projects only) and that they
-- created; every other export folder stays closed (storage_exports_issued_select still opens an issued revision's).
create policy storage_exports_own_job_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'exports'
    and (storage.foldername(name))[1] = (select private.tenant_id())::text
    and exists (
      select 1 from public.job j
      where j.kind = 'export'
        and j.created_by = (select private.app_user_id())
        and j.tenant_id::text = (storage.foldername(name))[1]
        and j.project_id::text = (storage.foldername(name))[2]
        and j.id::text = (storage.foldername(name))[3])
  );
