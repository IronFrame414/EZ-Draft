// EZD-3127 (2.5D build spec "Selection types"; AC-EZD-3127-3; vault/build/assumptions/EZD-3127.md): the stored image
// of one project selection, answered only as a short signed link. GET (View projects, project scope): 200 { url,
// expiresIn } (seconds, server/selections/product-images.ts SELECTION_IMAGE_LINK_SECONDS); 404 project_not_found,
// selection_not_found, no_image (the selection keeps no image). Never stored (no-store).
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../../../server/auth/supabase-server';
import { reportRouteFailure } from '../../../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../../../server/permissions';
import { selectionImageLink } from '../../../../../../../server/selections/product-images';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/material-selections/[selectionId]/image';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Ctx = { params: Promise<{ id: string; selectionId: string }> };

export async function GET(_request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id, selectionId } = await params;
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
    if (denied) return denied;
    if (!z.uuid().safeParse(selectionId).success) return fail(404, 'selection_not_found');
    const r = await selectionImageLink(createSessionClient(), { projectId: id, selectionId });
    if (!r.ok) {
      if (r.code === 'selection_not_found') return fail(404, 'selection_not_found');
      if (r.code === 'no_image') return fail(404, 'no_image', 'error.selection_not_found');
      return fail(404, 'project_not_found');
    }
    return Response.json(r.value, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
