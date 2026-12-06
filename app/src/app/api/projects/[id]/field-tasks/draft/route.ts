// EZD-1420 (S22 Field tasks Controls "Draft tasks with AI: Builds draft tasks per room and phase from the model's
// Demo and New objects and the room's template (15h). Shown as drafts for review. Never published without review.
// Needs a connection"; Permissions: Edit field tasks): POST → 202 { jobId }: queues the field_task_draft job
// (EZD-1408), which replaces the project's drafts. Its progress arrives on the project channel (job.progress).
// Order: 401, 403, 404 for a malformed id or a project out of scope, then the session client; 500 otherwise.
import { z } from 'zod';
import { createSessionClient } from '../../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../../server/errors/route-failure';
import { enqueueJob } from '../../../../../../server/jobs/enqueue';
import { requireApiPermission, requirePermission } from '../../../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/field-tasks/draft';

const fail = (status: number, code: string) =>
  Response.json({ error: { code, message_key: `error.${code}` } }, { status, headers });

type Ctx = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('edit_field_tasks');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'edit_field_tasks', { projectId: id });
    if (denied) return denied;
    const db = createSessionClient();
    const project = await db.from('project').select('id').eq('id', id).maybeSingle();
    if (project.error) throw project.error;
    if (project.data === null) return fail(404, 'project_not_found');
    const job = await enqueueJob(db, {
      kind: 'field_task_draft',
      projectId: id,
      payload: { projectId: id },
    });
    return Response.json({ jobId: job.id }, { status: 202, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
