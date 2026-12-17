// EZD-901b (S11 Permissions "View: View projects"; 11 rules 7, 11): the project's architect references and the
// conversions still running, for the editor's plan. Order: 401, 403 without View projects, 404 for a malformed
// project id, 403 outside the caller's scope, then the read under RLS; any other failure is 500 after
// reportRouteFailure. Answers are never stored (no-store).
// EZD-922a (S11 States "Empty: no reference uploaded; prompt to upload DXF", "Unreadable file: error message with
// Upload again"; S11 Permissions "Upload reference ...: Upload references";
// vault/build/assumptions/EZD-922a.md Settled "Empty and error", "Events", Open "First upload"): POST (Upload references)
// `{ sourceFileId, revLabel }` queues the reference_convert job (EZD-901a) that turns an uploaded DXF drawing of this
// project (source_file kind dxf, upload finished) into the project's reference. It writes no event
// (Settled "Events": this ticket adds none). Order: 401, 403 without Upload references, 404 for a malformed project id, 403 outside the caller's
// scope, 400 for a body that is not exactly that, 404 for a file the caller cannot see in this project, 409 for a file
// not finished or not a DXF drawing. 202 `{ jobId }`.
// EZD-2180 (S11 Events "reference.uploaded (new)"; audit 2026-12-17 N10; vault/build/assumptions/EZD-2180.md): once the
// conversion is queued, reference.uploaded (the project, file, its kind, the letter and the job) is emitted under the
// member; the event log sink writes it and a failed write is reported without failing the upload. This replaces the
// "writes no event" line above. The project's tenant is read with the file, through the caller's client.
import { z } from 'zod';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { reportError } from '../../../../../server/errors/report';
import { emit } from '../../../../../server/events';
import { enqueueJob } from '../../../../../server/jobs/enqueue';
import { requireApiPermission, requirePermission } from '../../../../../server/permissions';
import { listProjectReferences } from '../../../../../server/references/reference-read';
import { readSourceFileRefs } from '../../../../../server/storage/source-files';
import { ARCH_REV_PATTERN } from '../../../../../lib/reference/arch-rev';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/references';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
    if (denied) return denied;
    const list = await listProjectReferences(createSessionClient(), id);
    return Response.json(list, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}

const uploadSchema = z.strictObject({
  sourceFileId: z.uuid(),
  revLabel: z.string().regex(ARCH_REV_PATTERN),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('upload_references');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'upload_references', { projectId: id });
    if (denied) return denied;

    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return fail(400, 'invalid_input');
    }
    const body = uploadSchema.safeParse(raw);
    if (!body.success) return fail(400, 'invalid_input');

    const db = createSessionClient();
    const fileId = body.data.sourceFileId;
    // Read through the caller's client (RLS), by the source file helper (EZD-322: only it names the table).
    const [files, project] = await Promise.all([
      readSourceFileRefs(db, [fileId]),
      db.from('project').select('tenant_id').eq('id', id).maybeSingle(),
    ]);
    if (project.error) throw project.error;
    const file = files.get(fileId.toLowerCase());
    if (file === undefined || file.projectId !== id || !project.data) return fail(404, 'file_not_found');
    if (file.kind !== 'dxf' || !file.uploaded) {
      return fail(409, 'source_file_not_ready', 'error.file_not_found');
    }

    const job = await enqueueJob(db, {
      kind: 'reference_convert',
      projectId: id,
      payload: { sourceFileId: fileId, revLabel: body.data.revLabel },
    });
    try {
      await emit(
        'reference.uploaded',
        {
          projectId: id,
          sourceFileId: fileId,
          fileKind: 'dxf',
          revLabel: body.data.revLabel,
          jobId: job.id,
        },
        { tenantId: project.data.tenant_id, projectId: id, actorId: p.session.appUserId },
      );
    } catch {
      await reportError(new Error('reference_uploaded_emit_failed'), { source: 'function', location: ROUTE });
    }
    return Response.json({ jobId: job.id }, { status: 202, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
