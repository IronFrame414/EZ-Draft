// EZD-1006 (S07 Controls "Save view" "Saves current camera as a named camera_view; prompts for a name", "Saved view
// row"; S07 Permissions "Save view ... Edit model. No edit lock needed."; S07 Events "camera_view.saved (new)";
// vault/build/assumptions/EZD-1006.md Settled rows).
// GET (View projects, project scope): 200 { views: [{ id, name, mode, position, target, up, fov, halfHeight,
// eyeHeight, thumbUrl }] }, oldest first; thumbUrl is a 900 s signed link or null.
// POST (Edit model, project scope, no lock): body { name, camera, thumbnail } where thumbnail is base64 WebP under
// 40,960 bytes or null; 201 { view }. Emits camera_view.saved { viewId, overwrite: false } after the commit (event log
// only); a failed emit is reported and the save stands. Never stored (no-store).
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import {
  cameraSchema,
  createCameraView,
  decodeThumb,
  isViewThumb,
  listCameraViews,
  viewNameSchema,
} from '../../../../../server/camera-views/camera-views';
import { errorType } from '../../../../../server/errors/fingerprint';
import { reportError } from '../../../../../server/errors/report';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { emit } from '../../../../../server/events';
import { requireApiPermission, requirePermission } from '../../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/camera-views';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const bodySchema = z
  .object({
    name: viewNameSchema,
    camera: cameraSchema,
    thumbnail: z.string().max(60000).nullable(),
  })
  .strict();

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
    if (denied) return denied;
    const r = await listCameraViews(createSessionClient(), id);
    if (!r.ok) return fail(404, 'project_not_found');
    return Response.json({ views: r.value }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}

export async function POST(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('edit_model');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'edit_model', { projectId: id });
    if (denied) return denied;
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    let thumbnail: Uint8Array | null = null;
    if (body.data.thumbnail !== null) {
      thumbnail = decodeThumb(body.data.thumbnail);
      if (thumbnail === null || !isViewThumb(thumbnail)) return fail(400, 'invalid_input');
    }
    const r = await createCameraView(createSessionClient(), {
      projectId: id,
      name: body.data.name,
      camera: body.data.camera,
      thumbnail,
      appUserId: p.session.appUserId,
    });
    if (!r.ok) {
      if (r.code === 'permission_denied')
        return fail(403, 'permission_denied', 'error.not_authorized');
      return fail(404, 'project_not_found');
    }
    try {
      await emit(
        'camera_view.saved',
        { viewId: r.value.id, overwrite: false },
        { tenantId: r.tenantId, projectId: id, actorId: p.session.appUserId },
      );
    } catch (e) {
      try {
        await reportError(new Error('camera_view_saved_emit_failed'), {
          source: 'function',
          location: ROUTE,
          tags: { 'ezd.cause': errorType(e) },
        });
      } catch {
        /* reportError never throws; guarded as route-failure.ts does */
      }
    }
    return Response.json({ view: r.value }, { status: 201, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
