// EZD-903 (S11 Decisions 2 "Alignment"; S11 Permissions "Upload reference ...: Upload references";
// vault/build/assumptions/EZD-903.md Settled "What two-point align is", "Who may align, lock, undo", "Floor"): save one
// reference's alignment and the floor it draws on. Order: 401, 403 without Upload references, 404 for a malformed id,
// 403 outside the caller's scope, 400 (bad JSON or a body that is not exactly `{ alignment, floorId }`), then
// set_reference_alignment under the member's session (it checks the switch and scope again). 200 `{ alignment,
// floorId }`. No edit lock (the reference is not model data) and nothing on the undo stack. Never stored (no-store).
import { z } from 'zod';
import { createSessionClient } from '../../../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../../../server/permissions';
import { setReferenceAlignment } from '../../../../../../../server/references/reference-align';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/references/[refId]/alignment';

// The migration's check: offsets within 1,000,000", rotation in (-180, 180], residual >= 0.
const LIMIT = 1_000_000;
const alignmentSchema = z
  .object({
    method: z.enum(['two_point', 'one_point']),
    offset_x: z.number().finite().min(-LIMIT).max(LIMIT),
    offset_y: z.number().finite().min(-LIMIT).max(LIMIT),
    rotation_deg: z.number().finite().gt(-180).lte(180),
    residual_in: z.number().finite().min(0).max(LIMIT),
  })
  .strict();
const bodySchema = z
  .object({
    alignment: alignmentSchema.nullable(),
    floorId: z.string().min(1).max(64).nullable(),
  })
  .strict();

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string; refId: string }> },
): Promise<Response> {
  try {
    const { id, refId } = await params;
    const p = await requireApiPermission('upload_references');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    if (!z.uuid().safeParse(refId).success)
      return fail(404, 'reference_not_found', 'error.file_not_found');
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

    const { alignment, floorId } = body.data;
    const result = await setReferenceAlignment(
      createSessionClient(),
      id,
      refId,
      alignment,
      floorId,
    );
    if (!result.ok) {
      if (result.code === 'permission_denied')
        return fail(403, 'permission_denied', 'error.not_authorized');
      if (result.code === 'invalid_input') return fail(400, 'invalid_input');
      return fail(404, 'reference_not_found', 'error.file_not_found');
    }
    return Response.json({ alignment, floorId }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
