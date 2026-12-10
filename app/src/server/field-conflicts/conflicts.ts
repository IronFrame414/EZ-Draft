// EZD-1414 (AC-EZD-1414-1 "A flagged conflict appears in the review pill and opens its location";
// vault/build/assumptions/EZD-1414.md Settled "The list", "How a conflict leaves the list"): the server side of the
// Field conflicts list. Reads go through the member's session client (RLS: field_pin, model_object and app_user select
// policies decide what is seen). Mark resolved goes only through resolve_field_conflict
// (20261211090000_field_conflicts_list.sql), which checks Edit model and scope again, sets the pin resolved and
// resolves its review item, so the pill drops.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { FieldConflictView, FieldConflictsView } from '../../lib/field-conflicts/types';
import type { Database } from '../db/database.types';
import { measuredObject } from '../field-measurements/approve-change';
import { objectRef } from '../field-measurements/review';
import { signedDownloadUrl, StorageError, type DbClient } from '../storage/objects';
import { readPlanObjects } from '../supplier-tags/plan';

type Db = SupabaseClient<Database>;

// Long enough to open the photo from the list; the link is never stored (as EZD-1410's pin photo).
export const CONFLICT_PHOTO_SECONDS = 300;

const lower = (s: string) => s.toLowerCase();

async function photoUrl(client: Db, path: string | null): Promise<string | null> {
  if (path === null) return null;
  try {
    return await signedDownloadUrl(client as DbClient, { bucket: 'media', path }, { expiresIn: CONFLICT_PHOTO_SECONDS });
  } catch (e) {
    if (e instanceof StorageError && e.code === 'object_not_found') return null;
    throw e;
  }
}

/** The project's open conflict pins, newest first. */
export async function readFieldConflicts(
  client: Db,
  projectId: string,
): Promise<Omit<FieldConflictsView, 'canResolve'>> {
  const [rows, objects] = await Promise.all([
    client
      .from('field_pin')
      .select('id, xy, room_id, object_id, photo_path, note, measured, drawing, delta, created_by, created_at')
      .eq('project_id', projectId)
      .eq('kind', 'conflict')
      .eq('status', 'open')
      .order('created_at', { ascending: false })
      .then(({ data, error }) => {
        if (error) throw error;
        return data;
      }),
    readPlanObjects(client, projectId),
  ]);

  const userIds = [...new Set(rows.map((r) => r.created_by).filter((u): u is string => u !== null))];
  const names = new Map<string, string>();
  if (userIds.length > 0) {
    const { data, error } = await client.from('app_user').select('id, name').in('id', userIds);
    if (error) throw error;
    for (const u of data) if (u.name?.trim()) names.set(u.id, u.name.trim());
  }
  const roomName = (id: string | null): string | null => {
    if (id === null) return null;
    const room = objects.find((o) => o.type === 'room' && lower(o.id) === lower(id));
    return room?.type === 'room' ? room.data.attributes.name : null;
  };

  const conflicts = await Promise.all(
    rows.map(async (r): Promise<FieldConflictView> => {
      const xy = r.xy as { x?: unknown; y?: unknown } | null;
      return {
        id: r.id,
        objectId: r.object_id,
        object: objectRef(measuredObject(objects, r.object_id)),
        roomName: roomName(r.room_id),
        measured: Number(r.measured),
        drawing: Number(r.drawing),
        delta: Number(r.delta),
        xy: { x: Number(xy?.x ?? 0), y: Number(xy?.y ?? 0) },
        note: r.note,
        photoUrl: await photoUrl(client, r.photo_path),
        flaggedBy: r.created_by === null ? null : (names.get(r.created_by) ?? null),
        flaggedAt: r.created_at,
      };
    }),
  );
  return { conflicts };
}

export type ResolveOutcome =
  | { ok: true }
  | { ok: false; code: 'permission_denied' | 'not_found' };

type RpcResult = { data: unknown; error: { code?: string; message?: string } | null };

/** Mark resolved. A pin already resolved (another member pressed it first) counts as done: it is off the list. */
export async function resolveFieldConflict(client: Db, projectId: string, pinId: string): Promise<ResolveOutcome> {
  const rpc = client.rpc.bind(client) as unknown as (fn: string, a: Record<string, unknown>) => PromiseLike<RpcResult>;
  const { data, error } = await rpc('resolve_field_conflict', { p_project: projectId, p_pin: pinId });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    if (error.code === 'P0002') return { ok: false, code: 'not_found' };
    throw error;
  }
  const status = (data as { status?: string } | null)?.status;
  if (status !== 'ok' && status !== 'resolved') throw new Error('resolve_field_conflict_unexpected_result');
  return { ok: true };
}
