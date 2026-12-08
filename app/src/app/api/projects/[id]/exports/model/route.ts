// EZD-1014 (08 Exports "3D for EZ Binder | GLB", "iPhone AR | USDZ"; vault/build/assumptions/EZD-1014.md Settled "Which
// version and where the files go"): start the 3D model export of one saved version. Body { versionId } (the checkpoint
// the browser just made; null: the project's newest version, for a member without Edit model, who cannot make one).
// Answers 200 { versionId, uploads: { glb, usdz } }: a signed upload for each file of that version not stored yet
// (null for one that is), at exports/<tenant>/<project>/model/<version>/model.glb|usdz (storage_exports_model_insert
// takes only server-signed ones). Order: 401, 403 without Export, 404 for a malformed project id, 403 outside the
// caller's scope, 400 for an unreadable body, 404 for a project RLS hides, 404 version_not_found for a version that
// is not the project's (as the session reads it); any other failure is 500 after reportRouteFailure.
import { z } from 'zod';
import { createSessionClient } from '../../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../../server/errors/route-failure';
import {
  modelExportPaths,
  readModelProject,
  resolveModelVersion,
  signModelUploads,
} from '../../../../../../server/exports/model-export';
import { requireApiPermission, requirePermission } from '../../../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/exports/model';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const bodySchema = z.strictObject({ versionId: z.uuid().nullable() });

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('export');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'export', { projectId: id });
    if (denied) return denied;
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    const client = createSessionClient();
    const project = await readModelProject(client, id);
    if (project === null) return fail(404, 'project_not_found');
    const versionId = await resolveModelVersion(client, id, body.data.versionId);
    if (versionId === null) return fail(404, 'version_not_found');
    const uploads = await signModelUploads(client, modelExportPaths(project.tenantId, id, versionId));
    return Response.json({ versionId, uploads }, { headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
