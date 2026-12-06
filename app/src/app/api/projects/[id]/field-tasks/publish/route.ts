// EZD-1420 (S22 Field tasks Controls "Publish selected / Publish all: Marks drafts as published tasks. Published
// tasks show in the field pack after the next issue"; Permissions: Edit field tasks, no edit lock):
// POST { ids? } → 200 { published }: the listed drafts, or every draft of the project without ids. Order: 401, 403,
// 404 for a malformed id or a project out of scope, 400 for an unreadable body, then the session client; 500.
import { z } from 'zod';
import { createSessionClient } from '../../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../../server/errors/route-failure';
import { publishBodySchema, publishFieldTasks } from '../../../../../../server/field-tasks/office';
import { requireApiPermission, requirePermission } from '../../../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/field-tasks/publish';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('edit_field_tasks');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'edit_field_tasks', { projectId: id });
    if (denied) return denied;
    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return fail(400, 'invalid_input');
    }
    const body = publishBodySchema.safeParse(raw);
    if (!body.success) return fail(400, 'invalid_input');
    const r = await publishFieldTasks(createSessionClient(), id, body.data.ids);
    if (!r.ok) {
      if (r.code === 'permission_denied')
        return fail(403, 'permission_denied', 'error.not_authorized');
      if (r.code === 'invalid_input') return fail(400, 'invalid_input');
      return fail(404, 'project_not_found');
    }
    return Response.json({ published: r.value }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
