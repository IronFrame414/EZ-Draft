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
// EZD-1407 (S17 Send measurement, Flag conflict to office; Events field.measurement_submitted,
// field.conflict_flagged): a measurement (Send field measurement) or a conflict_flag (Flag conflict) carries
// FieldMeasureOps; other ops are refused (400). The database writes the field_measurement or field_pin row, opens the
// review item and notifies the office in the same transaction as the record; once recorded the route emits the event.
// EZD-1410 (S17 Tab: Photo; Events field_photo.added): a photo_pin (Photo notes) carries PhotoPinOps; other ops are
// refused (400). The database writes the field_pin of kind note in the same transaction as the record
// (20261210140000_photo_pin_action.sql); once recorded the route emits field_photo.added once.
// EZD-1412 (S17 States "Revision conflict on reconnect"; Events offline_change.conflicted): an action made on a
// version older than the newest sent one is recorded, not applied, and answered 200 { status: 'conflicted', syncedAt,
// made, current, currentVersionId }; it emits offline_change.conflicted once and nothing else. A Resend names the
// conflicted action it replaces (`replaces`). POST { id, kind, discard: true } is the phone's Discard of its own
// conflicted action: the kind's switch, then 200 { status: 'discarded' } or 404 when it is not the caller's.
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
  discardBodySchema,
  discardFieldAction,
  fieldActionOpsValid,
  fieldMeasureOpsSchema,
  fieldMeasureRow,
  fieldMeasureSendOpsSchema,
  photoPinOpsSchema,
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
    const read = await readFieldBody(request, z.union([syncBodySchema, discardBodySchema]));
    if (read instanceof Response) return read;
    const key = FIELD_ACTION_PERMISSION[read.body.kind];
    const p = await requireApiPermission(key);
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fieldFail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, key, { projectId: id });
    if (denied) return denied;
    if ('discard' in read.body) {
      const d = await discardFieldAction(
        createSessionClient() as unknown as DbClient,
        id,
        read.body,
      );
      if (!d.ok) return fieldRefused(d.code);
      return Response.json({ status: 'discarded' }, { status: 200, headers: fieldHeaders });
    }
    const body = read.body;
    if (!fieldActionOpsValid(body)) return fieldFail(400, 'invalid_input');
    const saved = body.kind === 'pdf_saved' ? pdfSavedOps.safeParse(body.ops) : null;
    if (saved !== null && !saved.success) return fieldFail(400, 'invalid_input');

    const client = createSessionClient();
    const r = await syncFieldAction(client as unknown as DbClient, id, body);
    if (!r.ok) return fieldRefused(r.code);
    if (r.status === 'conflicted') {
      const ctx = { tenantId: r.tenantId, projectId: id, actorId: p.session.appUserId };
      if (!r.duplicate)
        await reported(() =>
          emit(
            'offline_change.conflicted',
            {
              id: body.id,
              kind: body.kind,
              made: r.conflict.made,
              current: r.conflict.current,
              currentVersionId: r.conflict.currentVersionId,
            },
            ctx,
          ),
        );
      return Response.json(
        { status: 'conflicted', syncedAt: r.syncedAt, ...r.conflict },
        { status: 200, headers: fieldHeaders },
      );
    }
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
      if (body.kind === 'measurement' || body.kind === 'conflict_flag') {
        const kind = body.kind;
        const ops = fieldMeasureOpsSchema.parse(body.ops);
        await reported(async () => {
          const row = await fieldMeasureRow(client as unknown as DbClient, kind, body.id);
          const rest = {
            projectId: id,
            changeId: body.id,
            roomId: ops.roomId,
            objectId: ops.objectId,
            measured: ops.measured,
            drawing: ops.drawing,
            delta: ops.measured - ops.drawing,
            photo: row?.photo ?? null,
            note: ops.note,
            by: p.session.appUserId,
            at: r.syncedAt,
          };
          if (kind === 'measurement')
            await emit('field.measurement_submitted', { measurementId: row?.id ?? null, ...rest }, ctx);
          else await emit('field.conflict_flagged', { pinId: row?.id ?? null, ...rest }, ctx);
        });
      }
      if (body.kind === 'photo_pin') {
        const ops = photoPinOpsSchema.parse(body.ops);
        await reported(async () => {
          const row = await fieldMeasureRow(client as unknown as DbClient, 'photo_pin', body.id);
          await emit(
            'field_photo.added',
            {
              projectId: id,
              pinId: row?.id ?? null,
              changeId: body.id,
              roomId: ops.roomId,
              xy: ops.xy,
              photo: row?.photo ?? null,
              note: ops.note,
              by: p.session.appUserId,
              at: r.syncedAt,
            },
            ctx,
          );
        });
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
