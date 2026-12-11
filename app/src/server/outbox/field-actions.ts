// EZD-1402 (03c offline_change; 03b Architecture rule 9; vault/build/assumptions.md EZD-1402): the server side of a
// queued field action. A photo is signed for upload first (start), then the action is recorded (sync), both through
// definer functions under the member's session. Errors map by code; anything else is thrown to the route.
import { z } from 'zod';
import {
  FIELD_ACTION_KINDS,
  FIELD_NOTE_MAX_CHARS,
  FIELD_PHOTO_EXTS,
  type FieldActionKind,
  type FieldPhotoExt,
  type StaleConflict,
} from '../../lib/outbox/field-action';
import type { SignedUpload } from '../../lib/storage/upload';
import { roomsSchema } from '../../field-measure/rooms';
import { createFieldMeasureImport } from '../imports/field-measure-import';
import { StorageError, createSignedUpload, type DbClient } from '../storage/objects';

export type FieldActionRefusal =
  'permission_denied' | 'project_not_found' | 'invalid_input' | 'photo_missing';

const UUID = z.uuid();

// The body of POST /api/projects/[id]/field-actions (what the device sends; field-sync.ts).
export const syncBodySchema = z
  .object({
    id: UUID,
    deviceId: UUID,
    kind: z.enum(FIELD_ACTION_KINDS),
    ops: z.record(z.string(), z.unknown()),
    baseVersionId: UUID.nullable(),
    queuedAt: z.number().int().nonnegative(),
    photo: z.enum(FIELD_PHOTO_EXTS).nullable(),
    // EZD-1412: the conflicted action a Resend replaces; missing from a phone built before EZD-1412.
    replaces: UUID.nullable().optional(),
  })
  .strict();

export type SyncBody = z.infer<typeof syncBodySchema>;

// EZD-1417 (S17b Send to office): the ops of a field_measure_send are the rooms sent, each checked as the phone
// saves them (field-measure/rooms.ts); the database applies them to field_measure_session
// (supabase/migrations/20261121230000_field_measure_send.sql).
export const fieldMeasureSendOpsSchema = z.object({ rooms: roomsSchema }).strict();

// EZD-1407 (S17 Send measurement, Flag conflict to office): the ops of a measurement and of a conflict_flag
// (lib/outbox/field-action.ts FieldMeasureOps). The database checks the same and that the issue is the project's
// (supabase/migrations/20261210100002_field_measure_actions.sql).
const point = z.strictObject({
  x: z.number().min(-1_000_000).max(1_000_000),
  y: z.number().min(-1_000_000).max(1_000_000),
});
export const fieldMeasureOpsSchema = z.strictObject({
  issueId: UUID,
  roomId: UUID.nullable(),
  objectId: UUID.nullable(),
  a: point,
  b: point,
  measured: z.number().positive().max(100_000),
  drawing: z.number().min(0).max(100_000),
  note: z.string().min(1).max(FIELD_NOTE_MAX_CHARS).nullable(),
});

// EZD-1410 (S17 Tab: Photo; lib/outbox/field-action.ts PhotoPinOps): the ops of a photo_pin. The database checks the
// same and that the issue, when named, is the project's (supabase/migrations/20261210140000_photo_pin_action.sql).
export const photoPinOpsSchema = z.strictObject({
  issueId: UUID.nullable(),
  roomId: UUID.nullable(),
  xy: point,
  note: z.string().min(1).max(FIELD_NOTE_MAX_CHARS).nullable(),
});

/**
 * False when a kind's ops are known to be wrong: a field_measure_send whose rooms are not a room list, a
 * measurement or conflict_flag that is not a measurement, or a photo_pin that is not a pin. The route answers 400
 * after its permission checks.
 */
export function fieldActionOpsValid(body: Pick<SyncBody, 'kind' | 'ops'>): boolean {
  if (body.kind === 'field_measure_send') return fieldMeasureSendOpsSchema.safeParse(body.ops).success;
  if (body.kind === 'measurement' || body.kind === 'conflict_flag')
    return fieldMeasureOpsSchema.safeParse(body.ops).success;
  if (body.kind === 'photo_pin') return photoPinOpsSchema.safeParse(body.ops).success;
  return true;
}

// EZD-1407: the row a recorded measurement (field_measurement) or conflict_flag (field_pin) made, for its event.
// EZD-1410: and the field_pin a photo_pin made. Null when it cannot be read back.
export async function fieldMeasureRow(
  client: DbClient,
  kind: 'measurement' | 'conflict_flag' | 'photo_pin',
  changeId: string,
): Promise<{ id: string; photo: string | null } | null> {
  const { data, error } = await client
    .from(kind === 'measurement' ? 'field_measurement' : 'field_pin')
    .select('id, photo_path')
    .eq('change_id', changeId)
    .maybeSingle();
  if (error) throw error;
  return data === null ? null : { id: data.id, photo: data.photo_path };
}

export const photoBodySchema = z
  .object({ id: UUID, kind: z.enum(FIELD_ACTION_KINDS), photo: z.enum(FIELD_PHOTO_EXTS) })
  .strict();

function refusal(error: { code?: string; message?: string }): FieldActionRefusal | null {
  if (error.code === '42501') return 'permission_denied';
  if (error.code === 'P0002') return 'project_not_found';
  if (error.code === '22023') return 'invalid_input';
  if (error.code === 'P0001' && error.message === 'photo_missing') return 'photo_missing';
  return null;
}

export type PhotoStart =
  { ok: true; upload: SignedUpload | null } | { ok: false; code: FieldActionRefusal };

// `upload` is null when the photo is already stored (a resend after the upload went through).
export async function startFieldPhoto(
  client: DbClient,
  projectId: string,
  body: { id: string; kind: FieldActionKind; photo: FieldPhotoExt },
): Promise<PhotoStart> {
  const { data, error } = await client.rpc('start_field_photo', {
    p_project: projectId,
    p_action: body.id,
    p_kind: body.kind,
    p_ext: body.photo,
  });
  if (error) {
    const code = refusal(error);
    if (code === null) throw error;
    return { ok: false, code };
  }
  const parsed = z.object({ path: z.string().min(1), stored: z.boolean() }).safeParse(data);
  if (!parsed.success) throw new Error('start_field_photo_unexpected_result');
  if (parsed.data.stored) return { ok: true, upload: null };
  try {
    return {
      ok: true,
      upload: await createSignedUpload(client, { bucket: 'media', path: parsed.data.path }),
    };
  } catch (e) {
    if (e instanceof StorageError && e.code === 'upload_refused') {
      return { ok: false, code: 'invalid_input' };
    }
    throw e;
  }
}

// EZD-1412 (S17 States "Revision conflict on reconnect"): an action made on an older version is recorded but not
// applied; the answer names the version it was made on and the newest sent one (20261211120000_stale_field_actions.sql).
const versionRefSchema = z
  .object({ kind: z.enum(['version', 'rev']), no: z.number().int().nonnegative() })
  .nullable();

export type SyncResult =
  | { ok: true; status: 'synced' | 'duplicate'; syncedAt: string; tenantId: string }
  | {
      ok: true;
      status: 'conflicted';
      syncedAt: string;
      tenantId: string;
      conflict: StaleConflict;
      // A resend of an action already recorded as conflicted (its event was emitted then).
      duplicate: boolean;
    }
  | { ok: false; code: FieldActionRefusal };

// EZD-1412: the phone's Discard of its own conflicted action. The body names the kind, so the route checks its switch.
export const discardBodySchema = z
  .object({ id: UUID, kind: z.enum(FIELD_ACTION_KINDS), discard: z.literal(true) })
  .strict();

export type DiscardResult = { ok: true } | { ok: false; code: FieldActionRefusal };

export async function discardFieldAction(
  client: DbClient,
  projectId: string,
  body: z.infer<typeof discardBodySchema>,
): Promise<DiscardResult> {
  const { error } = await client.rpc('discard_field_action', {
    p_project: projectId,
    p_id: body.id,
    p_kind: body.kind,
  });
  if (error) {
    const code = refusal(error);
    if (code === null) throw error;
    return { ok: false, code };
  }
  return { ok: true };
}

export async function syncFieldAction(
  client: DbClient,
  projectId: string,
  body: SyncBody,
): Promise<SyncResult> {
  const { data, error } = await client.rpc('sync_field_action', {
    p_id: body.id,
    p_project: projectId,
    p_device: body.deviceId,
    p_kind: body.kind,
    p_ops: body.ops as never,
    p_base_version: body.baseVersionId as string,
    p_queued_at: new Date(body.queuedAt).toISOString(),
    p_photo: body.photo as string,
    ...(body.replaces ? { p_replaces: body.replaces } : {}),
  });
  if (error) {
    const code = refusal(error);
    if (code === null) throw error;
    return { ok: false, code };
  }
  const parsed = z
    .object({
      status: z.enum(['synced', 'duplicate', 'conflicted']),
      syncedAt: z.string().min(1),
      tenantId: UUID,
      made: versionRefSchema.optional(),
      current: versionRefSchema.optional(),
      currentVersionId: UUID.nullable().optional(),
      duplicate: z.boolean().optional(),
    })
    .safeParse(data);
  if (!parsed.success) throw new Error('sync_field_action_unexpected_result');
  if (parsed.data.status === 'conflicted') {
    return {
      ok: true,
      status: 'conflicted',
      syncedAt: parsed.data.syncedAt,
      tenantId: parsed.data.tenantId,
      conflict: {
        made: parsed.data.made ?? null,
        current: parsed.data.current ?? null,
        currentVersionId: parsed.data.currentVersionId ?? null,
      },
      duplicate: parsed.data.duplicate === true,
    };
  }
  // EZD-1418 (S17b Desktop side "sent rooms appear in Import review"): a recorded send becomes its import. On a
  // resend (duplicate) too, so an import lost to an error here is made when the phone sends again; a failure throws,
  // the route answers 500 and the phone keeps the action queued.
  if (body.kind === 'field_measure_send') {
    const ops = fieldMeasureSendOpsSchema.safeParse(body.ops);
    if (ops.success) await createFieldMeasureImport(client, projectId, body.id, ops.data.rooms);
  }
  return {
    ok: true,
    status: parsed.data.status,
    syncedAt: parsed.data.syncedAt,
    tenantId: parsed.data.tenantId,
  };
}
