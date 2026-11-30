// EZD-901b (S11 Permissions "View: View projects"; 11 rule 5; docs/architecture.md Architect references (EZD-901a)
// "EZD-901b serves the objects through a server route"): one ready reference's units, origin and layers, each
// model-space layer file with a 900 s signed link. Order: 401, 403 without View projects, 404 for a malformed id,
// 403 outside the caller's scope, 404 when the caller's own read (RLS) finds no ready reference of this project;
// only then does the secret-key client read the manifest and sign the files it names. Never stored (no-store).
// EZD-905 (S11 "Paper-space layout selector"): `?space=n` answers one paper-space layout's files instead of model
// space's; a malformed or unknown space is 404.
import { z } from 'zod';
import { createSessionClient } from '../../../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../../../server/errors/route-failure';
import { createJobsDbClient } from '../../../../../../../server/jobs/db';
import { requireApiPermission, requirePermission } from '../../../../../../../server/permissions';
import {
  ReferenceReadFailure,
  referenceFiles,
} from '../../../../../../../server/references/reference-read';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/references/[refId]/files';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const SPACE = /^\d{1,4}$/;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; refId: string }> },
): Promise<Response> {
  try {
    const { id, refId } = await params;
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    if (!z.uuid().safeParse(refId).success)
      return fail(404, 'reference_not_found', 'error.file_not_found');
    const spaceParam = new URL(request.url).searchParams.get('space');
    if (spaceParam !== null && !SPACE.test(spaceParam))
      return fail(404, 'reference_not_found', 'error.file_not_found');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
    if (denied) return denied;
    try {
      const member = createSessionClient();
      const secret = createJobsDbClient();
      const reference =
        spaceParam === null
          ? await referenceFiles(member, secret, id, refId)
          : await referenceFiles(member, secret, id, refId, Number(spaceParam));
      return Response.json({ reference }, { status: 200, headers });
    } catch (e) {
      if (e instanceof ReferenceReadFailure && e.code === 'reference_not_found') {
        return fail(404, 'reference_not_found', 'error.file_not_found');
      }
      throw e;
    }
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
