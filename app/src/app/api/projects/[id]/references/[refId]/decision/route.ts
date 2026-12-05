// EZD-910 (S11 Keep Arch rev B, Accept Arch rev C; S11 Decisions 1, 5 "Keep/Accept need Upload references";
// vault/build/assumptions/EZD-910.md Settled "What the buttons act on", "Permission and lock"): Keep or Accept one
// version of a reference.
// POST `{ versionId, decision: 'kept' | 'accepted' }` (public.decide_reference_version). Order: 401, 403 without
// Upload references, 404 for a malformed id, 403 outside the caller's scope, 400 for a body that is not exactly that,
// 404 when the version is not a version of this reference the caller can see (or not ready), 409 when it is already
// the current version. 200 `{ ok: true }`. Model objects are never changed. Never stored (no-store).
import { z } from 'zod';
import { createSessionClient } from '../../../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../../../server/permissions';
import {
  decideReferenceVersion,
  isVersionOf,
} from '../../../../../../../server/references/reference-decision';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/references/[refId]/decision';

const bodySchema = z.strictObject({
  versionId: z.uuid(),
  decision: z.enum(['kept', 'accepted']),
});

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });
const notFound = () => fail(404, 'reference_not_found', 'error.file_not_found');

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; refId: string }> },
): Promise<Response> {
  try {
    const { id, refId } = await params;
    const p = await requireApiPermission('upload_references');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    if (!z.uuid().safeParse(refId).success) return notFound();
    const denied = requirePermission(p.ctx, 'upload_references', { projectId: id });
    if (denied) return denied;
    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return fail(400, 'invalid_input');
    }
    const body = bodySchema.safeParse(raw);
    if (!body.success) return fail(400, 'invalid_input');
    const client = createSessionClient();
    if (
      !(await isVersionOf(client, {
        projectId: id,
        referenceId: refId,
        versionId: body.data.versionId,
      }))
    )
      return notFound();
    const done = await decideReferenceVersion(client, {
      projectId: id,
      versionId: body.data.versionId,
      decision: body.data.decision,
    });
    if (!done.ok) {
      if (done.code === 'permission_denied')
        return fail(403, 'permission_denied', 'error.not_authorized');
      if (done.code === 'already_current')
        return fail(409, 'already_current', 'error.invalid_input');
      if (done.code === 'invalid_input') return fail(400, 'invalid_input');
      return notFound();
    }
    return Response.json({ ok: true }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
