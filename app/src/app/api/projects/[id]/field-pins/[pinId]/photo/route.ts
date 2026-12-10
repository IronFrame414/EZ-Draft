// EZD-1410 (S17 Photo pin "Tap opens photo + note"; Permissions "View field pack, all tabs ...: View projects (scoped
// to assigned projects)"): GET of a photo pin's photo. Order as the thumbnail route: 401, 403, 404 (a malformed id, a
// project out of scope, a pin that is not the project's or has no photo), then 302 to a short signed link.
import { z } from 'zod';
import { createSessionClient } from '../../../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../../../server/errors/route-failure';
import { pinPhotoUrl } from '../../../../../../../server/field-pin/pin-photo';
import { requireApiPermission, requirePermission } from '../../../../../../../server/permissions';
import type { DbClient } from '../../../../../../../server/storage/objects';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/field-pins/[pinId]/photo';

// A missing pin reads as a missing file ("That file isn't available."): error. messages go to every page, so no new
// one is added for a line no screen shows (CLAUDE.md rule 11).
const fail = (status: number, code: string) =>
  Response.json(
    { error: { code, message_key: code === 'pin_not_found' ? 'error.file_not_found' : `error.${code}` } },
    { status, headers },
  );

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string; pinId: string }> },
): Promise<Response> {
  try {
    const { id, pinId } = await params;
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
    if (denied) return denied;
    if (!z.uuid().safeParse(pinId).success) return fail(404, 'pin_not_found');

    const result = await pinPhotoUrl(createSessionClient() as unknown as DbClient, id, pinId);
    if (!result.ok) return fail(404, result.code);
    return new Response(null, { status: 302, headers: { Location: result.url, ...headers } });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
