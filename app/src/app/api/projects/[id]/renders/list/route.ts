// EZD-1110 (S08 Layout "Renders list for this angle (status pills)"; S08 Controls "Renders list row"; S08 States
// "Render pending (queued / running): row shows progress and estimated time", "Render failed: row shows error and
// Retry", "Permission-denied: tiers and actions the user lacks are hidden"; vault/build/assumptions/EZD-1110.md).
// GET (View projects, project scope): 200 { renders: RenderListRow[], nextRenderNo, retryTiers } for one angle:
// ?cameraViewId=<uuid> (a saved view), ?sitePhotoId=<uuid> (a site photo), ?angle=camera (an unsaved model camera), or
// none (every render of the project). retryTiers: the tiers whose Run <tier> renders the viewer has, so Retry shows only
// on those rows. Never stored (no-store). No cost is sent.
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../../server/auth/supabase-server';
import { reportRouteFailure } from '../../../../../../server/errors/route-failure';
import { can, requireApiPermission, requirePermission } from '../../../../../../server/permissions';
import type { PermissionKey } from '../../../../../../lib/permissions/catalog';
import { listRenders, type RenderListAngle } from '../../../../../../server/renders/list';
import { RENDER_TIERS, type RenderTier } from '../../../../../../server/renders/renders';
import { StorageError } from '../../../../../../server/storage/objects';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/renders/list';

const RUN_KEY: Record<RenderTier, PermissionKey> = {
  fast: 'run_fast_renders',
  standard: 'run_standard_renders',
  photoreal: 'run_photoreal_renders',
};

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Ctx = { params: Promise<{ id: string }> };

function angleOf(url: URL): RenderListAngle | null {
  const view = url.searchParams.get('cameraViewId');
  const photo = url.searchParams.get('sitePhotoId');
  const angle = url.searchParams.get('angle');
  const given = [view, photo, angle].filter((v) => v !== null).length;
  if (given > 1) return null;
  if (view !== null)
    return z.uuid().safeParse(view).success ? { kind: 'view', cameraViewId: view } : null;
  if (photo !== null)
    return z.uuid().safeParse(photo).success ? { kind: 'photo', sitePhotoId: photo } : null;
  if (angle !== null) return angle === 'camera' ? { kind: 'camera' } : null;
  return { kind: 'all' };
}

export async function GET(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
    if (denied) return denied;
    const angle = angleOf(new URL(request.url));
    if (angle === null) return fail(400, 'invalid_input');
    const list = await listRenders(createSessionClient(), id, angle);
    const retryTiers = RENDER_TIERS.filter((t) => can(p.ctx, RUN_KEY[t], { projectId: id }));
    return Response.json({ ...list, retryTiers }, { status: 200, headers });
  } catch (e) {
    if (e instanceof StorageError) return fail(503, 'storage_unavailable');
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
