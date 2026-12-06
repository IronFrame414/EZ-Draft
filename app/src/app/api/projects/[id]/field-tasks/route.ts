// EZD-1420 (S22 Field tasks Permissions "View: View projects. Draft, edit, reorder, delete, publish tasks ...: Edit
// field tasks"; Data shown; Controls "Add task"; Decisions 2; AC-EZD-1420-1 drafts stay hidden from crew).
// GET → 200 { canEdit, tasks, templates, lastIssue }; tasks hold drafts only for a caller with Edit field tasks.
// POST { roomId, room, phase, phasePosition, text } → 201 { id }: a draft at the end of the room's phase.
// Order: 401, 403 (no View projects / no Edit field tasks), 404 for a malformed id or a project out of scope, 400
// for an unreadable body or text that is empty or over 1000 characters, then the session client; 500 otherwise.
import { z } from 'zod';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import {
  addBodySchema,
  addFieldTask,
  readOfficeTasks,
  TASK_TEXT_MAX,
} from '../../../../../server/field-tasks/office';
import { can, requireApiPermission, requirePermission } from '../../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/field-tasks';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
    if (denied) return denied;
    const canEdit = can(p.ctx, 'edit_field_tasks', { projectId: id });
    const list = await readOfficeTasks(createSessionClient(), id, canEdit);
    if (list === null) return fail(404, 'project_not_found');
    return Response.json(list, { status: 200, headers });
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
    const body = addBodySchema.safeParse(raw);
    if (!body.success) return fail(400, 'invalid_input');
    const text = body.data.text.trim();
    if (text.length === 0 || text.length > TASK_TEXT_MAX || body.data.phase.trim() === '')
      return fail(400, 'invalid_input');
    const r = await addFieldTask(createSessionClient(), id, body.data);
    if (!r.ok) {
      if (r.code === 'permission_denied')
        return fail(403, 'permission_denied', 'error.not_authorized');
      if (r.code === 'project_not_found' || r.code === 'task_not_found')
        return fail(404, 'project_not_found');
      return fail(400, 'invalid_input');
    }
    return Response.json({ id: r.value }, { status: 201, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
