// EZD-1006 (S07 Controls "Saved view rename / delete / update (not in mockup)": "Rename, overwrite with current
// camera, delete." "Edit model."; S07 Events "camera_view.saved (new), camera_view.deleted (new)";
// vault/build/assumptions/EZD-1006.md Settled "Events": saved on overwrite, deleted on delete, none on rename).
// PATCH (Edit model, project scope, no lock): body { name } renames; body { camera, thumbnail } overwrites the camera
// and its thumbnail (base64 WebP under 40,960 bytes, or null to keep none new); 200 { view }.
// DELETE (Edit model): 200 { ok: true }. 404 view_not_found for a view that is not in the project.
// EZD-2120 (S07 "Warn if a render or client gallery uses the view"): a DELETE of a view that renders use (a client
// gallery shows render rows) answers 409 view_in_use with { renders: <count> } and deletes nothing; the same DELETE
// with ?force=1 (the second press after the warning) deletes it, and each render keeps its camera. Never stored.
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../../server/auth/supabase-server';
import {
  cameraSchema,
  decodeThumb,
  deleteCameraView,
  isViewThumb,
  overwriteCameraView,
  renameCameraView,
  viewNameSchema,
  type CameraViewRefusal,
} from '../../../../../../server/camera-views/camera-views';
import { errorType } from '../../../../../../server/errors/fingerprint';
import { reportError } from '../../../../../../server/errors/report';
import { reportRouteFailure } from '../../../../../../server/errors/route-failure';
import { emit } from '../../../../../../server/events';
import { requireApiPermission, requirePermission } from '../../../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/camera-views/[viewId]';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const renameSchema = z.object({ name: viewNameSchema }).strict();
const overwriteSchema = z
  .object({ camera: cameraSchema, thumbnail: z.string().max(60000).nullable() })
  .strict();

type Ctx = { params: Promise<{ id: string; viewId: string }> };

function refused(code: CameraViewRefusal): Response {
  if (code === 'permission_denied') return fail(403, 'permission_denied', 'error.not_authorized');
  if (code === 'view_not_found') return fail(404, 'view_not_found', 'error.not_found');
  return fail(404, 'project_not_found');
}

// After the commit; a failed emit is reported and the change stands.
async function reportIfFails(code: string, send: () => Promise<unknown>): Promise<void> {
  try {
    await send();
  } catch (e) {
    try {
      await reportError(new Error(code), {
        source: 'function',
        location: ROUTE,
        tags: { 'ezd.cause': errorType(e) },
      });
    } catch {
      /* reportError never throws; guarded as route-failure.ts does */
    }
  }
}

async function gate(params: Ctx['params']) {
  const { id, viewId } = await params;
  const p = await requireApiPermission('edit_model');
  if (p instanceof Response) return p;
  if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
  const denied = requirePermission(p.ctx, 'edit_model', { projectId: id });
  if (denied) return denied;
  if (!z.uuid().safeParse(viewId).success) return fail(404, 'view_not_found', 'error.not_found');
  return { id, viewId, appUserId: p.session.appUserId };
}

export async function PATCH(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const g = await gate(params);
    if (g instanceof Response) return g;
    const raw: unknown = await request.json().catch(() => null);
    const client = createSessionClient();
    const rename = renameSchema.safeParse(raw);
    if (rename.success) {
      const r = await renameCameraView(client, {
        projectId: g.id,
        viewId: g.viewId,
        name: rename.data.name,
      });
      if (!r.ok) return refused(r.code);
      return Response.json({ view: r.value }, { status: 200, headers });
    }
    const overwrite = overwriteSchema.safeParse(raw);
    if (!overwrite.success) return fail(400, 'invalid_input');
    let thumbnail: Uint8Array | null = null;
    if (overwrite.data.thumbnail !== null) {
      thumbnail = decodeThumb(overwrite.data.thumbnail);
      if (thumbnail === null || !isViewThumb(thumbnail)) return fail(400, 'invalid_input');
    }
    const r = await overwriteCameraView(client, {
      projectId: g.id,
      viewId: g.viewId,
      camera: overwrite.data.camera,
      thumbnail,
    });
    if (!r.ok) return refused(r.code);
    await reportIfFails('camera_view_saved_emit_failed', () =>
      emit(
        'camera_view.saved',
        { viewId: g.viewId, overwrite: true },
        { tenantId: r.tenantId, projectId: g.id, actorId: g.appUserId },
      ),
    );
    return Response.json({ view: r.value }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}

export async function DELETE(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const g = await gate(params);
    if (g instanceof Response) return g;
    const force = new URL(request.url).searchParams.get('force') === '1';
    const r = await deleteCameraView(createSessionClient(), {
      projectId: g.id,
      viewId: g.viewId,
      force,
    });
    if (!r.ok && r.code === 'view_in_use') {
      return Response.json(
        {
          error: { code: 'view_in_use', message_key: 'office.scene3d_layers.views.delete_in_use' },
          renders: r.renders,
        },
        { status: 409, headers },
      );
    }
    if (!r.ok) return refused(r.code);
    await reportIfFails('camera_view_deleted_emit_failed', () =>
      emit(
        'camera_view.deleted',
        { viewId: g.viewId },
        { tenantId: r.tenantId, projectId: g.id, actorId: g.appUserId },
      ),
    );
    return Response.json({ ok: true }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
