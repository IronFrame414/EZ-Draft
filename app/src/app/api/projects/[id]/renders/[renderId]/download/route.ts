// EZD-1116 (S08b Permissions "Download: Export"; S08b Controls Download "Downloads the full-resolution image with the
// 'For illustration; drawings govern' label burned in"; S08b Events emitted "render.downloaded (new) on Download";
// S08b Decision 6; 08 Exports Single render; AC-EZD-1116-1; vault/build/assumptions/EZD-1116.md Settled "Download").
// GET (Export and View projects, project scope): 200 the render's full file in its stored format with the label burned
// in (server/renders/download.ts), as an attachment named "{code} {name}.{ext}"; then render.downloaded is written. A
// failed emit is reported and does not fail the download. 404 render_not_found for a render not in this project or with
// no file; 503 storage_unavailable when Storage does not answer. Never stored (no-store).
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../../../server/auth/supabase-server';
import { reportError } from '../../../../../../../server/errors/report';
import { reportRouteFailure } from '../../../../../../../server/errors/route-failure';
import { emit } from '../../../../../../../server/events';
import { requireApiPermission, requirePermission } from '../../../../../../../server/permissions';
import {
  attachment,
  burnLabel,
  downloadFileName,
  readRenderDownload,
  UnsupportedRenderFormat,
} from '../../../../../../../server/renders/download';
import { StorageError } from '../../../../../../../server/storage/objects';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/renders/[renderId]/download';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Ctx = { params: Promise<{ id: string; renderId: string }> };

export async function GET(_request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id, renderId } = await params;
    const p = await requireApiPermission('export');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success || !z.uuid().safeParse(renderId).success)
      return fail(404, 'render_not_found', 'error.invalid_input');
    const denied =
      requirePermission(p.ctx, 'view_projects', { projectId: id }) ??
      requirePermission(p.ctx, 'export', { projectId: id });
    if (denied) return denied;
    const client = createSessionClient();
    const render = await readRenderDownload(client, id, renderId);
    if (render === null) return fail(404, 'render_not_found', 'error.invalid_input');
    const image = await burnLabel(render.bytes);
    try {
      await emit(
        'render.downloaded',
        { renderId },
        { tenantId: render.tenantId, projectId: id, actorId: p.session.appUserId },
      );
    } catch {
      await reportError(new Error('render_downloaded_emit_failed'), { source: 'function', location: ROUTE });
    }
    return new Response(Buffer.from(image.bytes), {
      status: 200,
      headers: {
        ...headers,
        'Content-Type': image.contentType,
        'Content-Length': String(image.bytes.byteLength),
        'Content-Disposition': attachment(downloadFileName(render.code, render.name, image.ext)),
      },
    });
  } catch (e) {
    if (e instanceof StorageError) return fail(503, 'storage_unavailable');
    if (e instanceof UnsupportedRenderFormat) return fail(404, 'render_not_found', 'error.invalid_input');
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
