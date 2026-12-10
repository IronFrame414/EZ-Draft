// EZD-1413 (S21 Field measurements review; AC-EZD-1413-1 "Approving updates the model and lists conflicts";
// AC-EZD-1413-2 "Reject notifies the Foreman with the note"; vault/build/assumptions/EZD-1413.md Settled rows): the
// server side of the review screen. Reads go through the member's session client (RLS: field_measurement,
// field_measurement_review, model_object and import_session select policies decide what is seen). Writes go only
// through saveObjects (save_objects, under the edit lock) and decide_field_measurement
// (20261210200000_field_measurement_review.sql), which checks Approve field measurements, scope and the lock again.
// - Approve: the model change is saved first (EZD-919's order), then the measurement is settled. The change sets the
//   field value, so an Approve sent again after a failed settle changes nothing more.
// - Reject: the note is required; the database notifies the Foreman with it.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ModelObject } from '@ezdraft/geometry';
import { effectiveValue } from '../../lib/defaults/values';
import { objectLabel } from '../../lib/field-measurements/label';
import type {
  ApproveConflictView,
  FieldMeasurementView,
  FieldMeasurementsView,
  MeasuredObjectRef,
  MeasurementStatus,
  SentRoomSet,
} from '../../lib/field-measurements/types';
import { reviewTolerance } from '../../lib/imports/review-conflicts';
import type { Database } from '../db/database.types';
import { loadTenantDefaults } from '../defaults/defaults';
import { importReviewPath } from '../imports/field-measure-import';
import { getT } from '../messages/get-t';
import { saveObjects } from '../model/model';
import { signedDownloadUrl, StorageError, type DbClient } from '../storage/objects';
import { readPlanObjects } from '../supplier-tags/plan';
import { approveChange, approveConflicts, measuredObject, type Measured } from './approve-change';

type Db = SupabaseClient<Database>;

// Long enough to open the photo from the inspector; the link is never stored (as EZD-1410's pin photo).
export const MEASUREMENT_PHOTO_SECONDS = 300;

const lower = (s: string) => s.toLowerCase();

const point = (v: unknown): { x: number; y: number } => {
  const p = v as { x?: unknown; y?: unknown } | null;
  return { x: Number(p?.x ?? 0), y: Number(p?.y ?? 0) };
};

/** The reference that names the measured object (lib/field-measurements/label.ts). */
export function objectRef(m: Measured | null): MeasuredObjectRef {
  if (m === null) return { kind: 'none' };
  const o = m.object;
  const attrs = (o.data as { attributes?: Record<string, unknown> }).attributes ?? {};
  const num = typeof attrs.number === 'number' ? attrs.number : null;
  if (o.type === 'wall') return { kind: 'wall', number: num };
  if (o.type === 'opening') return { kind: 'opening', opening: o.data.attributes.kind, number: num };
  if (o.type === 'fixture') return { kind: 'fixture', fixture: o.data.attributes.kind };
  const code = typeof attrs.code === 'string' && attrs.code.trim() !== '' ? attrs.code.trim() : null;
  return { kind: 'cabinet', code };
}

async function readTolerance(client: Db): Promise<number> {
  return reviewTolerance(effectiveValue('measurement_tolerance', await loadTenantDefaults(client)));
}

async function photoUrl(client: Db, path: string | null): Promise<string | null> {
  if (path === null) return null;
  try {
    return await signedDownloadUrl(client as DbClient, { bucket: 'media', path }, { expiresIn: MEASUREMENT_PHOTO_SECONDS });
  } catch (e) {
    if (e instanceof StorageError && e.code === 'object_not_found') return null;
    throw e;
  }
}

/** The rooms sent from Field measure still waiting in Import review (EZD-1418), newest first. */
async function readSentRooms(client: Db, projectId: string): Promise<SentRoomSet[]> {
  const { data, error } = await client
    .from('import_session')
    .select('job_id, items, created_at')
    .eq('project_id', projectId)
    .eq('source_kind', 'field_measure')
    .eq('status', 'ready')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data.flatMap((s) => {
    if (s.job_id === null) return [];
    const items = Array.isArray(s.items) ? (s.items as { type?: unknown; name?: unknown; boundary?: unknown }[]) : [];
    const rooms = items
      .filter((i) => i.type === 'room')
      .map((r) => ({
        name: typeof r.name === 'string' && r.name.trim() !== '' ? r.name.trim() : '',
        walls: Array.isArray(r.boundary) ? r.boundary.length : 0,
      }));
    return [{ jobId: s.job_id, href: importReviewPath(projectId, s.job_id), rooms }];
  });
}

/** The screen's read: every measurement of the project (newest first), the tolerance and the sent rooms. */
export async function readFieldMeasurements(client: Db, projectId: string): Promise<FieldMeasurementsView> {
  const [rows, objects, tolerance, sentRooms, sent, openConflicts] = await Promise.all([
    client
      .from('field_measurement')
      .select(
        'id, status, object_id, room_id, point_a, point_b, measured_value, drawing_value, photo_path, note, submitted_by, submitted_at, base_version_id, created_at',
      )
      .eq('project_id', projectId)
      .order('submitted_at', { ascending: false })
      .then(({ data, error }) => {
        if (error) throw error;
        return data;
      }),
    readPlanObjects(client, projectId),
    readTolerance(client),
    readSentRooms(client, projectId),
    client
      .from('model_version')
      .select('id, version_no, created_at')
      .eq('project_id', projectId)
      .eq('is_sent', true)
      .order('created_at', { ascending: false })
      .then(({ data, error }) => {
        if (error) throw error;
        return data;
      }),
    // EZD-1414: the count on the footnote's Conflicts link (board S21 "Conflicts (1)").
    client
      .from('field_pin')
      .select('id', { count: 'exact', head: true })
      .eq('project_id', projectId)
      .eq('kind', 'conflict')
      .eq('status', 'open')
      .then(({ count, error }) => {
        if (error) throw error;
        return count ?? 0;
      }),
  ]);

  const ids = rows.map((r) => r.id);
  const reviews =
    ids.length === 0
      ? []
      : await client
          .from('field_measurement_review')
          .select('measurement_id, note, reviewer, decided_at')
          .in('measurement_id', ids)
          .then(({ data, error }) => {
            if (error) throw error;
            return data;
          });
  const userIds = [
    ...new Set(
      [...rows.map((r) => r.submitted_by), ...reviews.map((r) => r.reviewer)].filter((u): u is string => u !== null),
    ),
  ];
  const names = new Map<string, string>();
  if (userIds.length > 0) {
    const { data, error } = await client.from('app_user').select('id, name').in('id', userIds);
    if (error) throw error;
    for (const u of data) if (u.name?.trim()) names.set(u.id, u.name.trim());
  }
  const reviewOf = new Map(reviews.map((r) => [r.measurement_id, r]));
  const sentById = new Map(sent.map((v) => [v.id, v]));
  const newestSent = sent[0] ?? null;
  const roomName = (id: string | null): string | null => {
    if (id === null) return null;
    const room = objects.find((o) => o.type === 'room' && lower(o.id) === lower(id));
    return room?.type === 'room' ? room.data.attributes.name : null;
  };

  const measurements = await Promise.all(
    rows.map(async (r): Promise<FieldMeasurementView> => {
      const m = measuredObject(objects, r.object_id);
      const base = r.base_version_id === null ? null : (sentById.get(r.base_version_id) ?? null);
      const review = reviewOf.get(r.id);
      // Stale: the phone viewed a version older than the newest sent one (S21 States).
      const stale =
        newestSent !== null && r.base_version_id !== null && r.base_version_id !== newestSent.id &&
        (base === null || base.created_at < newestSent.created_at);
      return {
        id: r.id,
        status: r.status as MeasurementStatus,
        objectId: r.object_id,
        object: objectRef(m),
        roomName: roomName(r.room_id),
        measured: Number(r.measured_value),
        model: m === null ? Number(r.drawing_value) : m.modelValue,
        drawing: Number(r.drawing_value),
        pointA: point(r.point_a),
        pointB: point(r.point_b),
        submittedBy: r.submitted_by === null ? null : (names.get(r.submitted_by) ?? null),
        submittedAt: r.submitted_at,
        note: r.note,
        photoUrl: await photoUrl(client, r.photo_path),
        baseVersionNo: base?.version_no ?? null,
        stale,
        syncedAt: r.created_at,
        decision:
          review === undefined
            ? null
            : {
                note: review.note,
                reviewer: review.reviewer === null ? null : (names.get(review.reviewer) ?? null),
                decidedAt: review.decided_at,
              },
      };
    }),
  );
  return { tolerance, measurements, sentRooms, openConflicts };
}

type MeasurementRow = {
  id: string;
  status: string;
  object_id: string | null;
  measured_value: number;
  point_a: unknown;
};

async function readMeasurement(client: Db, projectId: string, id: string): Promise<MeasurementRow | null> {
  const { data, error } = await client
    .from('field_measurement')
    .select('id, status, object_id, measured_value, point_a')
    .eq('id', id)
    .eq('project_id', projectId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export type DecideFailure =
  | 'permission_denied'
  | 'not_found'
  | 'decided'
  | 'stale_lock_epoch'
  | 'save_conflict'
  | 'no_object'
  | 'invalid_input';

type RpcResult = { data: unknown; error: { code?: string; message?: string } | null };

async function decide(
  client: Db,
  args: { projectId: string; measurementId: string; decision: 'approved' | 'rejected'; object: string | null; note: string | null; lockEpoch: number | null },
): Promise<{ ok: true; submittedBy: string | null; tenantId: string } | { ok: false; code: DecideFailure }> {
  const rpc = client.rpc.bind(client) as unknown as (fn: string, a: Record<string, unknown>) => PromiseLike<RpcResult>;
  const { data, error } = await rpc('decide_field_measurement', {
    p_project: args.projectId,
    p_measurement: args.measurementId,
    p_decision: args.decision,
    p_object: args.object,
    p_note: args.note,
    p_lock_epoch: args.lockEpoch,
  });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    if (error.code === 'P0002') return { ok: false, code: 'not_found' };
    if (error.code === '22023') return { ok: false, code: 'invalid_input' };
    throw error;
  }
  const r = data as { status?: string; submitted_by?: string | null; tenant_id?: string };
  if (r.status === 'stale_lock_epoch') return { ok: false, code: 'stale_lock_epoch' };
  if (r.status === 'decided') return { ok: false, code: 'decided' };
  if (r.status !== 'ok') throw new Error('decide_field_measurement_unexpected_result');
  return { ok: true, submittedBy: r.submitted_by ?? null, tenantId: String(r.tenant_id) };
}

export type ApproveOutcome =
  | {
      ok: true;
      conflicts: ApproveConflictView[];
      objectId: string;
      measured: number;
      model: number;
      submittedBy: string | null;
      tenantId: string;
    }
  | { ok: false; code: DecideFailure };

/** Approve (Settled "What Approve changes"): the model takes the field value, then the measurement is approved. */
export async function approveFieldMeasurement(
  client: Db,
  input: { projectId: string; measurementId: string; lockEpoch: number; appUserId: string },
): Promise<ApproveOutcome> {
  const row = await readMeasurement(client, input.projectId, input.measurementId);
  if (row === null) return { ok: false, code: 'not_found' };
  if (row.status !== 'pending') return { ok: false, code: 'decided' };
  const objects: ModelObject[] = await readPlanObjects(client, input.projectId);
  const m = measuredObject(objects, row.object_id);
  if (m === null) return { ok: false, code: 'no_object' };
  const measured = Number(row.measured_value);
  const conflicts = approveConflicts(objects, m, measured, await readTolerance(client));
  const seq = await client
    .from('model_object')
    .select('updated_seq')
    .eq('project_id', input.projectId)
    .eq('object_id', m.object.id)
    .maybeSingle();
  if (seq.error) throw seq.error;
  const saved = await saveObjects(
    client,
    input.projectId,
    { lockEpoch: input.lockEpoch, changes: [approveChange(m, measured, point(row.point_a), seq.data?.updated_seq ?? 0)] },
    input.appUserId,
  );
  if (!saved.ok) {
    if (saved.code === 'permission_denied') return { ok: false, code: 'permission_denied' };
    if (saved.code === 'project_not_found') return { ok: false, code: 'not_found' };
    if (saved.code === 'stale_lock_epoch') return { ok: false, code: 'stale_lock_epoch' };
    if (saved.code === 'save_conflict') return { ok: false, code: 'save_conflict' };
    return { ok: false, code: 'invalid_input' };
  }
  const settled = await decide(client, {
    projectId: input.projectId,
    measurementId: input.measurementId,
    decision: 'approved',
    object: null,
    note: null,
    lockEpoch: input.lockEpoch,
  });
  if (!settled.ok) return settled;
  return {
    ok: true,
    conflicts: conflicts.map((c) => ({ ...c, point: { x: c.point.x, y: c.point.y } })),
    objectId: m.object.id,
    measured,
    model: m.modelValue,
    submittedBy: settled.submittedBy,
    tenantId: settled.tenantId,
  };
}

export type RejectOutcome =
  | { ok: true; object: string; objectId: string | null; submittedBy: string | null; tenantId: string }
  | { ok: false; code: DecideFailure };

/** Reject with note (S21 "Keeps the model value; note goes back to the Foreman's field pack"; Decision 2). */
export async function rejectFieldMeasurement(
  client: Db,
  input: { projectId: string; measurementId: string; note: string },
): Promise<RejectOutcome> {
  const row = await readMeasurement(client, input.projectId, input.measurementId);
  if (row === null) return { ok: false, code: 'not_found' };
  if (row.status !== 'pending') return { ok: false, code: 'decided' };
  const objects = await readPlanObjects(client, input.projectId);
  const label = objectLabel(objectRef(measuredObject(objects, row.object_id)));
  // The notification is stored with the object's name in English, as the other office notifications (EZD-110a).
  const object = getT('office', 'en')(label.key, label.params).slice(0, 100);
  const settled = await decide(client, {
    projectId: input.projectId,
    measurementId: input.measurementId,
    decision: 'rejected',
    object,
    note: input.note,
    lockEpoch: null,
  });
  if (!settled.ok) return settled;
  return { ok: true, object, objectId: row.object_id, submittedBy: settled.submittedBy, tenantId: settled.tenantId };
}
