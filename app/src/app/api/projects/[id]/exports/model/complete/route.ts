// EZD-1014 (08 Exports "3D for EZ Binder", "iPhone AR"; vault/build/assumptions/EZD-1014.md Settled "Which version and
// where the files go": "Files over 52,428,800 bytes fail with the error message"; "model.exported payload and
// download": { projectId, modelVersionId, glbPath, usdzPath }, paths not URLs, "the menu offers both files as 900 s
// signed downloads", no responsibility tick): finish the 3D model export of one version once the browser has written
// both files. Body { versionId }. Answers 200 { files: [{ name, url }] } (the GLB, then the USDZ) and emits
// model.exported, written by the event log sink; a failed write is reported without failing the export. Order: 401,
// 403 without Export, 404 for a malformed project id, 403 outside the caller's scope, 400 for an unreadable body, 404
// for a project RLS hides, 404 version_not_found, 404 file_not_found when a file is not stored, 413 model_too_large
// when one is over the limit; any other failure is 500 after reportRouteFailure.
import { z } from 'zod';
import { createSessionClient } from '../../../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../../../server/auth/ended-session';
import { reportError } from '../../../../../../../server/errors/report';
import { reportRouteFailure } from '../../../../../../../server/errors/route-failure';
import { emit } from '../../../../../../../server/events';
import {
  checkModelFiles,
  modelExportPaths,
  modelFileLinks,
  readModelProject,
  resolveModelVersion,
} from '../../../../../../../server/exports/model-export';
import { requireApiPermission, requirePermission } from '../../../../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/exports/model/complete';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const bodySchema = z.strictObject({ versionId: z.uuid() });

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
    const paths = modelExportPaths(project.tenantId, id, versionId);
    const check = await checkModelFiles(client, paths);
    if (check === 'missing') return fail(404, 'file_not_found');
    if (check === 'too_large') return fail(413, 'model_too_large', 'office.export_menu.model_too_large');
    const files = await modelFileLinks(client, paths, project.name);
    if (files === null) return fail(404, 'file_not_found');
    try {
      await emit(
        'model.exported',
        { projectId: id, modelVersionId: versionId, glbPath: paths.glb, usdzPath: paths.usdz },
        { tenantId: project.tenantId, projectId: id, actorId: p.session.appUserId },
      );
    } catch {
      await reportError(new Error('model_exported_emit_failed'), { source: 'function', location: ROUTE });
    }
    return Response.json({ files }, { headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
