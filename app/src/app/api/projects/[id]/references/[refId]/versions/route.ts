// EZD-908 (S11 Upload new version; S11 Permissions "Upload reference, upload new version ...: Upload references";
// vault/build/assumptions/EZD-908.md Settled "Upload new version", "From [Architect]"): one reference's versions.
// GET (View projects): the versions newest first, with the letter and From name the next upload starts with. Order:
// 401, 403 without View projects, 404 for a malformed id, 403 outside the caller's scope, 404 when the caller's own
// read (RLS) finds no such reference in this project.
// POST (Upload references): `{ sourceFileId, revLabel, sourceName? }` queues the reference_convert job that writes an
// uploaded DXF drawing (source_file kind dxf of this project, upload finished) as the reference's next version. Order:
// 401, 403 without Upload references, 404 for a malformed id, 403 outside the caller's scope, 400 for a body that is
// not exactly that, 404 for a reference or file the caller cannot see here, 409 for a file not finished or not a
// DXF drawing. 202 `{ jobId }`. Only the conversion job is queued: model objects are never changed (S11 Decisions 1).
// Never stored (no-store).
import { z } from 'zod';
import { createSessionClient } from '../../../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../../../server/errors/route-failure';
import { enqueueJob } from '../../../../../../../server/jobs/enqueue';
import { requireApiPermission, requirePermission } from '../../../../../../../server/permissions';
import { readSourceFileRefs } from '../../../../../../../server/storage/source-files';
import { ARCH_REV_PATTERN, SOURCE_NAME_MAX } from '../../../../../../../lib/reference/arch-rev';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/references/[refId]/versions';

const bodySchema = z.strictObject({
  sourceFileId: z.uuid(),
  revLabel: z.string().regex(ARCH_REV_PATTERN),
  sourceName: z.string().max(SOURCE_NAME_MAX).optional(),
});

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const notFound = () => fail(404, 'reference_not_found', 'error.file_not_found');

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; refId: string }> },
): Promise<Response> {
  try {
    const { id, refId } = await params;
    const p = await requireApiPermission('upload_references');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    if (!z.uuid().safeParse(refId).success) return notFound();
    const denied = requirePermission(p.ctx, 'upload_references', { projectId: id });
    if (denied) return denied;

    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return fail(400, 'invalid_input');
    }
    const body = bodySchema.safeParse(raw);
    if (!body.success) return fail(400, 'invalid_input');
    const sourceName = body.data.sourceName?.trim() ?? '';

    const db = createSessionClient();
    const fileId = body.data.sourceFileId;
    const [ref, files] = await Promise.all([
      db.from('reference_drawing').select('id').eq('id', refId).eq('project_id', id).maybeSingle(),
      readSourceFileRefs(db, [fileId]),
    ]);
    if (ref.error) throw ref.error;
    const file = files.get(fileId.toLowerCase());
    if (!ref.data || !file || file.projectId !== id) return notFound();
    if (file.kind !== 'dxf' || !file.uploaded) {
      return fail(409, 'source_file_not_ready', 'error.file_not_found');
    }

    const job = await enqueueJob(db, {
      kind: 'reference_convert',
      projectId: id,
      payload: {
        sourceFileId: fileId,
        revLabel: body.data.revLabel,
        versionOf: refId,
        ...(sourceName !== '' ? { sourceName } : {}),
      },
    });
    return Response.json({ jobId: job.id }, { status: 202, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
