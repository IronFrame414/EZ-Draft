// EZD-2116 (S22 inspector "photos"; S17 Task row; Permissions "View field pack, all tabs ...: View projects (scoped
// to assigned projects)"; AC-EZD-2116-1, -2, -3): GET a field task's photos. Without a query → 200 { photos:
// [{ changeId, at, url }] }, oldest first, each url a short signed link (the thumbnails). With ?open=<change id> →
// 302 to a fresh short signed link to that photo, full size (a click on a thumbnail). Order as the photo pin route:
// 401, 403, 404 (a malformed id, a project out of scope, a task that is not the project's, a photo the task does not
// have), then 200 or 302.
import { z } from 'zod';
import { createSessionClient } from '../../../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../../../server/errors/route-failure';
import { taskPhotoUrl, taskPhotos } from '../../../../../../../server/field-tasks/task-photos';
import { requireApiPermission, requirePermission } from '../../../../../../../server/permissions';
import type { DbClient } from '../../../../../../../server/storage/objects';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/field-tasks/[taskId]/photos';

// A missing photo reads as a missing file ("That file isn't available."), as the photo pin route does.
const fail = (status: number, code: string) =>
  Response.json(
    { error: { code, message_key: code === 'photo_not_found' ? 'error.file_not_found' : `error.${code}` } },
    { status, headers },
  );

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; taskId: string }> },
): Promise<Response> {
  try {
    const { id, taskId } = await params;
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
    if (denied) return denied;
    if (!z.uuid().safeParse(taskId).success) return fail(404, 'task_not_found');
    const client = createSessionClient() as unknown as DbClient;

    const open = new URL(request.url).searchParams.get('open');
    if (open !== null) {
      if (!z.uuid().safeParse(open).success) return fail(404, 'photo_not_found');
      const r = await taskPhotoUrl(client, id, taskId, open.toLowerCase());
      if (!r.ok) return fail(404, r.code);
      return new Response(null, { status: 302, headers: { Location: r.url, ...headers } });
    }
    const r = await taskPhotos(client, id, taskId);
    if (!r.ok) return fail(404, r.code);
    return Response.json({ photos: r.photos }, { headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
