// EZD-1411 (S17 Controls "Save PDF: Downloads the field pack PDF (in the user's language) to the phone. Works offline
// from the cached pack"; Permissions "Save PDF: View projects (scoped to assigned projects)", Decision 6;
// vault/build/assumptions/EZD-1411.md Settled "Offline Save PDF"): GET the issue's field pack PDF in a language
// (en, es). The bytes come from the issue's export job (exports bucket, read under the caller's session:
// storage_exports_field_pack_select) and are answered from this address, so the phone stores them under its own
// project (lib/pwa: sign-out and the cache budget cover it) and saves them with no network.
// Order as the field pack route: 401, 403, 404 (a malformed id, a project out of scope, an unknown language, or no
// such issue of the project), then 409 pdf_not_ready while the job has not written the file. A Spanish file that was
// not made (no Spanish member at issue) answers the English one. 200 application/pdf, attachment, named
// "{project name} field pack Version N.pdf" (Spanish "... paquete de campo Versión N.pdf").
import { z } from 'zod';
import { createSessionClient } from '../../../../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../../../../server/errors/route-failure';
import {
  FIELD_PACK_LANGUAGES,
  attachment,
  fieldPackFileName,
  fieldPackLabel,
  fieldPackPdfPath,
  type FieldPackLanguage,
} from '../../../../../../../../server/field-pack/pdf-file';
import { requireApiPermission, requirePermission } from '../../../../../../../../server/permissions';
import { readObject, type DbClient } from '../../../../../../../../server/storage/objects';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/field-pack/pdf/[issueId]/[lang]';

const fail = (status: number, code: string) =>
  Response.json({ error: { code, message_key: `error.${code}` } }, { status, headers });

type Ctx = { params: Promise<{ id: string; issueId: string; lang: string }> };

export async function GET(_request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id, issueId, lang } = await params;
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success || !z.uuid().safeParse(issueId).success)
      return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
    if (denied) return denied;
    const language = z.enum(FIELD_PACK_LANGUAGES).safeParse(lang);
    if (!language.success) return fail(404, 'file_not_found');
    const client = createSessionClient();
    const issue = await client
      .from('field_pack_issue')
      .select('tenant_id, project_id, pdf_job_id, model_version_id')
      .eq('id', issueId)
      .eq('project_id', id)
      .maybeSingle();
    if (issue.error) throw issue.error;
    if (issue.data === null || issue.data.pdf_job_id === null) return fail(404, 'file_not_found');
    const job = { tenant_id: issue.data.tenant_id, project_id: issue.data.project_id, id: issue.data.pdf_job_id };
    const tried: FieldPackLanguage[] = language.data === 'es' ? ['es', 'en'] : ['en'];
    for (const l of tried) {
      const bytes = await readObject(client as unknown as DbClient, {
        bucket: 'exports',
        path: fieldPackPdfPath(job, l),
      });
      if (bytes === null) continue;
      const [version, project] = await Promise.all([
        client.from('model_version').select('version_no').eq('id', issue.data.model_version_id).maybeSingle(),
        client.from('project').select('name').eq('id', id).maybeSingle(),
      ]);
      if (version.error) throw version.error;
      if (project.error) throw project.error;
      const label = fieldPackLabel(version.data?.version_no ?? null, l);
      const name = fieldPackFileName(project.data?.name ?? '', label, l);
      return new Response(bytes as BodyInit, {
        status: 200,
        headers: {
          ...headers,
          'Content-Type': 'application/pdf',
          'Content-Length': String(bytes.byteLength),
          'Content-Disposition': attachment(name),
          'Content-Language': l,
        },
      });
    }
    return fail(409, 'pdf_not_ready');
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
