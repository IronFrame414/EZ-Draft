// EZD-1014 (08 Exports "3D for EZ Binder | GLB", "iPhone AR | USDZ"; vault/build/assumptions/EZD-1014.md Settled "Which
// version and where the files go"): start the 3D model export of one saved version. Body { versionId } (the checkpoint
// the browser just made; null: the project's newest version, for a member without Edit model, who cannot make one).
// Answers 200 { versionId, uploads: { glb, usdz } }: a signed upload for each file of that version not stored yet
// (null for one that is), at exports/<tenant>/<project>/model/<version>/model.glb|usdz (storage_exports_model_insert
// takes only server-signed ones). Order: 401, 403 without Export, 404 for a malformed project id, 403 outside the
// caller's scope, 400 for an unreadable body, 404 for a project RLS hides, 404 version_not_found for a version that
// is not the project's (as the session reads it); any other failure is 500 after reportRouteFailure.
// EZD-1019 (vault/spikes/EZD-1018.md Decision "Viewing"; vault/build/assumptions/EZD-1019.md Settled "Parts that do
// not wait on the spike"): GET answers the AR link of the project's model for View in AR, with View projects. 200
// { url }: a 900 s signed link to the newest saved version's model.usdz (no download name, so Storage serves it inline
// for AR Quick Look), or null when there is no version, the version is older than the model's last saved change
// (max model_object.updated_at, deleted rows too, as the send functions read the saved time), or the session cannot
// see the file (it is not exported, the member has no Export: storage_exports_model_select, or Storage fails); the
// browser then builds the USDZ itself. Order: 401, 403 without View projects, 404 for a malformed project id, 403 outside the caller's
// scope, 404 for a project RLS hides; any other failure is 500 after reportRouteFailure.
import { z } from 'zod';
import { createSessionClient } from '../../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../../server/errors/route-failure';
import { StorageError, signedDownloadUrl, statObject } from '../../../../../../server/storage/objects';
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
    const client = createSessionClient();
    const [project, version, saved] = await Promise.all([
      readModelProject(client, id),
      client
        .from('model_version')
        .select('id, created_at')
        .eq('project_id', id)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(1),
      client
        .from('model_object')
        .select('updated_at')
        .eq('project_id', id)
        .order('updated_at', { ascending: false })
        .limit(1),
    ]);
    if (project === null) return fail(404, 'project_not_found');
    if (version.error) throw version.error;
    if (saved.error) throw saved.error;
    const newest = version.data[0];
    const savedAt = saved.data[0]?.updated_at;
    const none = () => Response.json({ url: null }, { headers });
    if (newest === undefined) return none();
    if (savedAt !== undefined && Date.parse(savedAt) > Date.parse(newest.created_at)) return none();
    const path = modelExportPaths(project.tenantId, id, newest.id).usdz;
    // A file the session cannot read (no Export) or Storage refusing answers null too: the browser can still build it.
    try {
      if ((await statObject(client, { bucket: 'exports', path })) === null) return none();
      const url = await signedDownloadUrl(client, { bucket: 'exports', path });
      return Response.json({ url }, { headers });
    } catch (e) {
      if (e instanceof StorageError) return none();
      throw e;
    }
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
