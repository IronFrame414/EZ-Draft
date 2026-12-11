// EZD-1413 (S21 Controls "Approve | Updates the model with the field value; then lists every conflict the change
// creates | Edit lock", "Reject with note | Keeps the model value; note goes back to the Foreman's field pack | Note
// required"; Permissions "Approve or reject: Approve field measurements, plus edit lock (approving changes the model)";
// Events field.measurement_approved, field.measurement_rejected; AC-EZD-1413-1, -2).
// POST body { decision: 'approve', lockEpoch } or { decision: 'reject', note } (note 1 to 1000 characters after
// trimming). Order: 401, 403 (no Approve field measurements), 404 (a malformed id, a project out of scope), 400 (bad
// body), then: 200 { status: 'approved', conflicts } or { status: 'rejected' }; 404 measurement_not_found; 409
// already_decided; 409 stale_lock_epoch without the lock (Approve); 409 save_conflict when the object changed since it
// was read; 409 measured_object_missing when the model no longer has the measured object. Approve saves the change
// through save_objects (Edit model and the lock), so a caller without Edit model gets 403. Once recorded the route
// emits the event; a failed emit is reported and the decision stands. Never stored (no-store).
import { z } from 'zod';
import { createSessionClient } from '../../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../../server/auth/ended-session';
import { errorType } from '../../../../../../server/errors/fingerprint';
import { reportError } from '../../../../../../server/errors/report';
import { reportRouteFailure } from '../../../../../../server/errors/route-failure';
import { emit } from '../../../../../../server/events';
import {
  approveFieldMeasurement,
  rejectFieldMeasurement,
  type DecideFailure,
} from '../../../../../../server/field-measurements/review';
import { requireApiPermission, requirePermission } from '../../../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/field-measurements/[measurementId]';
const EMIT_FAILED = 'field_measurement_event_failed';

const bodySchema = z.discriminatedUnion('decision', [
  z.strictObject({ decision: z.literal('approve'), lockEpoch: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) }),
  z.strictObject({ decision: z.literal('reject'), note: z.string().trim().min(1).max(1000) }),
]);

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

function refused(code: DecideFailure): Response {
  switch (code) {
    case 'permission_denied':
      return fail(403, 'permission_denied', 'error.not_authorized');
    case 'not_found':
      return fail(404, 'measurement_not_found', 'office.field_measurements.not_found');
    case 'decided':
      return fail(409, 'already_decided', 'office.field_measurements.already_decided');
    case 'stale_lock_epoch':
      return fail(409, 'stale_lock_epoch', 'error.stale_lock_epoch');
    case 'save_conflict':
      return fail(409, 'save_conflict', 'error.save_conflict');
    case 'no_object':
      return fail(409, 'measured_object_missing', 'office.field_measurements.object_missing');
    case 'invalid_input':
      return fail(400, 'invalid_input');
  }
}

// A failed emit is reported and never thrown: the decision is already recorded.
async function reported(send: () => Promise<unknown>): Promise<void> {
  try {
    await send();
  } catch (e) {
    try {
      await reportError(new Error(EMIT_FAILED), {
        source: 'function',
        location: ROUTE,
        tags: { 'ezd.cause': errorType(e) },
      });
    } catch {
      /* reportError never throws; guarded as route-failure.ts does */
    }
  }
}

type Ctx = { params: Promise<{ id: string; measurementId: string }> };

export async function POST(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id, measurementId } = await params;
    const p = await requireApiPermission('approve_field_measurements');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'approve_field_measurements', { projectId: id });
    if (denied) return denied;
    if (!z.uuid().safeParse(measurementId).success) return fail(404, 'measurement_not_found', 'office.field_measurements.not_found');
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    const client = createSessionClient();
    const by = p.session.appUserId;

    if (body.data.decision === 'approve') {
      const r = await approveFieldMeasurement(client, {
        projectId: id,
        measurementId,
        lockEpoch: body.data.lockEpoch,
        appUserId: by,
      });
      if (!r.ok) return refused(r.code);
      await reported(() =>
        emit(
          'field.measurement_approved',
          { projectId: id, measurementId, objectId: r.objectId, measured: r.measured, model: r.model, by },
          { tenantId: r.tenantId, projectId: id, actorId: by },
        ),
      );
      return Response.json({ status: 'approved', conflicts: r.conflicts }, { status: 200, headers });
    }

    const r = await rejectFieldMeasurement(client, { projectId: id, measurementId, note: body.data.note });
    if (!r.ok) return refused(r.code);
    await reported(() =>
      emit(
        'field.measurement_rejected',
        { projectId: id, measurementId, objectId: r.objectId, note: body.data.decision === 'reject' ? body.data.note : '', by },
        { tenantId: r.tenantId, projectId: id, actorId: by },
      ),
    );
    return Response.json({ status: 'rejected' }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
