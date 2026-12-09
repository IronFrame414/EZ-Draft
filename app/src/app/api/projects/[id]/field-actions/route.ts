// EZD-1402 (03c offline_change; phase-14 EZD-1402 "offline_change.synced"): records one queued field action.
// POST { id, deviceId, kind, ops, baseVersionId, queuedAt, photo } → 200 { status: 'synced' | 'duplicate',
// syncedAt }. Order: server/outbox/field-action-route.ts. A recorded action emits offline_change.synced once (a
// duplicate resend does not); a failed emit is reported and the action stands. EZD-1417: a recorded Send to office
// (field_measure_send) also emits field.measure_sent once; the office notification is written by the database in
// the same transaction as the record (supabase/migrations/20261121230000_field_measure_send.sql).
// EZD-1409 (07 field_task.completed "task, room, photos, by, at"): a recorded task check that completed its task
// (the database applies it in the same transaction, 20261126120000_field_task_actions.sql) emits
// field_task.completed once; a check of a task already done, or of no task, emits nothing.
// EZD-1411 (S17 Save PDF; Events field_pack.pdf_saved): a pdf_saved action (View projects) carries { issueId,
// language }; other ops are refused (400). Once recorded it emits field_pack.pdf_saved once.
import { z } from 'zod';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { completedTask } from '../../../../../server/field-tasks/completed';
import { errorType } from '../../../../../server/errors/fingerprint';
import { reportError } from '../../../../../server/errors/report';
import { emit } from '../../../../../server/events';
import {
  fieldFail,
  fieldHeaders,
  fieldRefused,
  fieldRouteFailed,
  readFieldBody,
} from '../../../../../server/outbox/field-action-route';
import {
  fieldActionOpsValid,
  fieldMeasureSendOpsSchema,
  syncBodySchema,
  syncFieldAction,
} from '../../../../../server/outbox/field-actions';
import type { DbClient } from '../../../../../server/storage/objects';
import { requireApiPermission, requirePermission } from '../../../../../server/permissions';
import { FIELD_ACTION_PERMISSION } from '../../../../../lib/outbox/field-action';

export const dynamic = 'force-dynamic';

const ROUTE = '/api/projects/[id]/field-actions';
const pdfSavedOps = z.strictObject({ issueId: z.uuid(), language: z.enum(['en', 'es']) });
const EMIT_FAILED = 'offline_change_event_failed';

// A failed emit is reported and never thrown: the action is already recorded.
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

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await params;
    const read = await readFieldBody(request, syncBodySchema);
    if (read instanceof Response) return read;
    const { body } = read;
    const key = FIELD_ACTION_PERMISSION[body.kind];
    const p = await requireApiPermission(key);
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fieldFail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, key, { projectId: id });
    if (denied) return denied;
    if (!fieldActionOpsValid(body)) return fieldFail(400, 'invalid_input');
    const saved = body.kind === 'pdf_saved' ? pdfSavedOps.safeParse(body.ops) : null;
    if (saved !== null && !saved.success) return fieldFail(400, 'invalid_input');

    const client = createSessionClient();
    const r = await syncFieldAction(client as unknown as DbClient, id, body);
    if (!r.ok) return fieldRefused(r.code);
    if (r.status === 'synced') {
      const ctx = { tenantId: r.tenantId, projectId: id, actorId: p.session.appUserId };
      await reported(() => emit('offline_change.synced', { id: body.id, kind: body.kind }, ctx));
      if (body.kind === 'task_check') {
        await reported(async () => {
          const done = await completedTask(client, id, body.id);
          if (done !== null) await emit('field_task.completed', done, ctx);
        });
      }
      if (saved?.success) {
        await reported(() =>
          emit(
            'field_pack.pdf_saved',
            {
              projectId: id,
              fieldPackIssueId: saved.data.issueId,
              language: saved.data.language,
              changeId: body.id,
            },
            ctx,
          ),
        );
      }
      const sent =
        body.kind === 'field_measure_send' ? fieldMeasureSendOpsSchema.safeParse(body.ops) : null;
      if (sent?.success) {
        await reported(() =>
          emit(
            'field.measure_sent',
            {
              projectId: id,
              changeId: body.id,
              // One length per wall (rooms.ts); measured counts the typed ones (the auto-filled wall is not stored).
              rooms: sent.data.rooms.map((room) => ({
                id: room.id,
                name: room.name,
                shape: room.shape,
                walls: room.lengths.length,
                measured: room.lengths.filter((l) => l !== null).length,
              })),
              by: p.session.appUserId,
              at: r.syncedAt,
            },
            ctx,
          ),
        );
      }
    }
    return Response.json(
      { status: r.status, syncedAt: r.syncedAt },
      { status: 200, headers: fieldHeaders },
    );
  } catch (e) {
    return fieldRouteFailed(e, ROUTE);
  }
}
