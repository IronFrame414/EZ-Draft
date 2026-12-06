// EZD-906 (S11 Convert layer, Convert all, Tool: Convert; S11 Permissions "Convert needs Edit model"; vault/build/
// assumptions/EZD-906.md Settled "How a conversion starts", "Who may convert"): send part of one reference version to
// Import review. Body { layers?: [{ name, role }], picks?: [{ layer, role, ranges }] }, at least one entry. Order:
// 401, 403 without Edit model, 404 for a malformed id, 403 outside the caller's scope, 400 for a body that does not
// parse, 404 for a reference version RLS hides, 409 for one that is not ready, 400 for a layer the version does not
// have or a selection too large even for Storage; then import.started (as EZD-301) and the import job (EZD-302/306).
// Picks too large for the job's payload are written to the jobs bucket beside the reference's files with the
// secret key (after the member's RLS read found the version), and the payload carries their path.
// 202 { projectId, jobId }: the browser opens /projects/[id]/import/[jobId]. Never stored (no-store).
import { z } from 'zod';
import { createSessionClient } from '../../../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../../../server/errors/route-failure';
import { emit } from '../../../../../../../server/events';
import { createJobsDbClient } from '../../../../../../../server/jobs/db';
import { enqueueJob } from '../../../../../../../server/jobs/enqueue';
import { requireApiPermission, requirePermission } from '../../../../../../../server/permissions';
import { uploadObject } from '../../../../../../../server/storage/objects';
import {
  referenceConvertBodySchema,
  startReferenceConversion,
} from '../../../../../../../server/references/reference-convert';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/references/[refId]/convert';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; refId: string }> },
): Promise<Response> {
  try {
    const { id, refId } = await params;
    const p = await requireApiPermission('edit_model');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    if (!z.uuid().safeParse(refId).success)
      return fail(404, 'reference_not_found', 'error.file_not_found');
    const denied = requirePermission(p.ctx, 'edit_model', { projectId: id });
    if (denied) return denied;

    const body = referenceConvertBodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');

    const started = await startReferenceConversion(
      createSessionClient(),
      id,
      refId,
      body.data,
      (path, bytes) =>
        uploadObject(createJobsDbClient(), { bucket: 'jobs', path }, bytes, 'application/json'),
    );
    if (!started.ok) {
      if (started.code === 'reference_not_found')
        return fail(404, 'reference_not_found', 'error.file_not_found');
      if (started.code === 'reference_not_ready')
        return fail(409, 'reference_not_ready', 'error.invalid_input');
      return fail(400, started.code, 'error.invalid_input');
    }
    await emit(
      'import.started',
      { projectId: id, sourceFileIds: [started.sourceFileId] },
      { tenantId: started.tenantId, projectId: id, actorId: p.session.appUserId },
    );
    const job = await enqueueJob(createSessionClient(), {
      kind: 'import',
      projectId: id,
      payload: started.payload,
    });
    return Response.json({ projectId: id, jobId: job.id }, { status: 202, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
