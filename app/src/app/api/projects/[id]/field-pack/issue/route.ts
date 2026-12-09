// EZD-1421 (S22 Field tasks Controls "Issue field pack"; Permissions "Issue field pack: Edit field tasks", no edit
// lock; Rules "Needs at least one published task or a sent version"): POST → 200 { issueId, issuedAt, modelVersionId,
// notified }. Order as the publish route: 401, 403, 404 for a malformed id or a project out of scope, then the session
// client; 409 nothing_to_issue when the project has no published task and no sent version; 500.
// EZD-1411 (Q-0209; assumptions EZD-1411 Settled "Responsibility box": the box sits on Issue field pack, where the PDFs
// are made, ticked once per issue and logged as EZD-736 logs it): the body is { acknowledged: true }; anything else
// answers 400 acknowledgement_required (message error.invalid_input, as EZD-736's issue route) once the gates are read,
// and issues nothing. After the issue, field_pack.responsibility_acknowledged is logged (a failed write is reported by
// the sink and the issue stands) and the job runner is started for the issue's PDF job. The answer adds pdfJobId.
import { z } from 'zod';
import { emit } from '../../../../../../server/events';
import { kickJobRunner } from '../../../../../../server/jobs/kick';
import { reportError } from '../../../../../../server/errors/report';
import { createSessionClient } from '../../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../../server/errors/route-failure';
import { requestIp } from '../../../../../../server/events/event-log';
import { issueFieldPack } from '../../../../../../server/field-pack/issue';
import { requireApiPermission, requirePermission } from '../../../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/field-pack/issue';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Ctx = { params: Promise<{ id: string }> };

const ackBody = z.object({ acknowledged: z.literal(true) });

async function acknowledged(request: Request): Promise<boolean> {
  try {
    return ackBody.safeParse(await request.json()).success;
  } catch {
    return false;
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
    if (!(await acknowledged(request)))
      return fail(400, 'acknowledgement_required', 'error.invalid_input');
    const r = await issueFieldPack(createSessionClient(), id, await requestIp());
    if (!r.ok) {
      if (r.code === 'permission_denied')
        return fail(403, 'permission_denied', 'error.not_authorized');
      if (r.code === 'nothing_to_issue')
        return fail(409, 'nothing_to_issue', 'office.field_tasks.issue_needs');
      return fail(404, 'project_not_found');
    }
    const { tenantId, ...answer } = r.value;
    try {
      if (tenantId === null) throw new Error('field_pack_issue_unread');
      await emit(
        'field_pack.responsibility_acknowledged',
        { action: 'issue', output: 'field_pack', fieldPackIssueId: r.value.issueId, jobId: r.value.pdfJobId },
        { tenantId, projectId: id, actorId: p.session.appUserId },
      );
    } catch {
      await reportError(new Error('field_pack_acknowledgement_emit_failed'), { source: 'function', location: ROUTE });
    }
    if (r.value.pdfJobId !== null) kickJobRunner();
    return Response.json(answer, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
