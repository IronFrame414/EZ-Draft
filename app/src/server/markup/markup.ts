// EZD-907 (S11 Markup tools, Permissions, Decision 6; 03c Tables markup; vault/build/assumptions/EZD-907.md Settled
// "The markup table", "The lock rule on the server", "Delete and edit", "Comment pin number and bubble"): the markup
// reads and writes. Reads go through the member's own client (the markup select policy); writes go only through the
// definer functions add_markup, delete_markup and edit_markup_comment (20261203150000_markup.sql), which check Add
// markup, the project scope and, for clouds, arrows, text and dims, the edit lock at the epoch sent.
// EZD-2037 (Q-0916; S03 Sketch; AC-EZD-2037-1..4): Sketch strokes are markup too: target plan, kind sketch, target_id
// the floor drawn on, geometry { shape } in model inches. add_plan_sketch (20261204120000_markup_plan_sketch.sql) adds
// one with Add markup and the lock; delete_markup removes one under the same rule. A reference's list also carries the
// project's sketches, so the Markup tab lists them with the other markup.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '../db/database.types';

export const MARKUP_KINDS = ['cloud', 'comment', 'arrow', 'dim', 'text'] as const;
export type MarkupKind = (typeof MARKUP_KINDS)[number];
/** Every kind the table holds (cabinet_tag is EZD-917's; sketch is EZD-2037's plan sketch). */
export type StoredMarkupKind = MarkupKind | 'cabinet_tag' | 'sketch';

/** The longest markup text (03c markup; Settled "The markup table"). */
export const MARKUP_TEXT_MAX = 1000;

export { SKETCH_MAX_POINTS } from './sketch-limits';

export type MarkupRow = {
  id: string;
  kind: StoredMarkupKind;
  geometry: Record<string, unknown>;
  text: string | null;
  number: number | null;
  authorId: string | null;
  authorName: string | null;
  createdAt: string;
  // EZD-2037: a plan sketch's floor (its target_id); null for reference markup.
  floorId: string | null;
};

type Db = SupabaseClient<Database>;

export type MarkupWriteCode =
  'permission_denied' | 'not_found' | 'invalid_input' | 'stale_lock_epoch';

type Fail = { ok: false; code: MarkupWriteCode };

function failOf(error: { code?: string }): Fail | null {
  if (error.code === '42501') return { ok: false, code: 'permission_denied' };
  if (error.code === 'P0002') return { ok: false, code: 'not_found' };
  if (error.code === '22023') return { ok: false, code: 'invalid_input' };
  return null;
}

/** The reference's grouping id (EZD-908), or null when the member cannot see that reference. */
export async function referenceGroupOf(
  client: Db,
  projectId: string,
  referenceId: string,
): Promise<string | null> {
  const { data, error } = await client
    .from('reference_drawing')
    .select('reference_id')
    .eq('id', referenceId)
    .eq('project_id', projectId)
    .maybeSingle();
  if (error) throw error;
  return (data?.reference_id as string | null | undefined) ?? null;
}

const COLUMNS =
  'id, target, target_id, kind, geometry, text, number, author_app_user_id, created_at, app_user(name)';

type ListedRow = {
  id: string;
  target: string;
  target_id: string;
  kind: string;
  geometry: unknown;
  text: string | null;
  number: number | null;
  author_app_user_id: string | null;
  created_at: string;
  app_user: unknown;
};

function rowOf(r: ListedRow): MarkupRow {
  const author = r.app_user as { name: string | null } | { name: string | null }[] | null;
  const name = Array.isArray(author) ? (author[0]?.name ?? null) : (author?.name ?? null);
  return {
    id: r.id,
    kind: r.kind as StoredMarkupKind,
    geometry: (r.geometry ?? {}) as Record<string, unknown>,
    text: r.text,
    number: r.number,
    authorId: r.author_app_user_id,
    authorName: name,
    createdAt: r.created_at,
    floorId: r.target === 'plan' ? r.target_id : null,
  };
}

/**
 * Every markup of the reference (all its versions), oldest first, then the project's plan sketches (EZD-2037), oldest
 * first. Null when the reference is not found.
 */
export async function listMarkups(
  client: Db,
  projectId: string,
  referenceId: string,
): Promise<MarkupRow[] | null> {
  const group = await referenceGroupOf(client, projectId, referenceId);
  if (group === null) return null;
  const { data, error } = await client
    .from('markup')
    .select(COLUMNS)
    .eq('project_id', projectId)
    .eq('target', 'reference')
    .eq('target_id', group)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true });
  if (error) throw error;
  const sketches = await listPlanSketches(client, projectId);
  return [...(data ?? []).map((r) => rowOf(r as ListedRow)), ...sketches];
}

/** EZD-2037: the project's plan sketches on every floor, oldest first (the member's select policy). */
export async function listPlanSketches(client: Db, projectId: string): Promise<MarkupRow[]> {
  const { data, error } = await client
    .from('markup')
    .select(COLUMNS)
    .eq('project_id', projectId)
    .eq('target', 'plan')
    .eq('kind', 'sketch')
    .order('created_at', { ascending: true })
    .order('id', { ascending: true });
  if (error) throw error;
  return (data ?? []).map((r) => rowOf(r as ListedRow));
}

/** EZD-2037: one plan sketch on a floor, with Add markup and the edit lock at `lockEpoch`. */
export async function addPlanSketch(
  client: Db,
  o: {
    projectId: string;
    floorId: string;
    geometry: Record<string, unknown>;
    lockEpoch: number | null;
  },
): Promise<{ ok: true; id: string } | Fail> {
  const { data, error } = await client.rpc('add_plan_sketch', {
    p_project: o.projectId,
    p_floor: o.floorId,
    p_geometry: o.geometry as Json,
    p_lock_epoch: o.lockEpoch as number,
  });
  if (error) {
    const f = failOf(error);
    if (f) return f;
    throw error;
  }
  const r = data as { status: string; id?: string };
  if (r.status !== 'ok') return { ok: false, code: 'stale_lock_epoch' };
  return { ok: true, id: r.id as string };
}

export async function addMarkup(
  client: Db,
  o: {
    projectId: string;
    referenceId: string;
    kind: MarkupKind;
    geometry: Record<string, unknown>;
    text: string | null;
    lockEpoch: number | null;
  },
): Promise<{ ok: true; id: string; number: number | null } | Fail> {
  const { data, error } = await client.rpc('add_markup', {
    p_project: o.projectId,
    p_reference: o.referenceId,
    p_kind: o.kind,
    p_geometry: o.geometry as Json,
    p_text: o.text as string,
    p_lock_epoch: o.lockEpoch as number,
  });
  if (error) {
    const f = failOf(error);
    if (f) return f;
    throw error;
  }
  const r = data as { status: string; id?: string; number?: number | null };
  if (r.status !== 'ok') return { ok: false, code: 'stale_lock_epoch' };
  return { ok: true, id: r.id as string, number: r.number ?? null };
}

export async function deleteMarkup(
  client: Db,
  o: { projectId: string; markupId: string; lockEpoch: number | null },
): Promise<{ ok: true } | Fail> {
  const { data, error } = await client.rpc('delete_markup', {
    p_project: o.projectId,
    p_markup: o.markupId,
    p_lock_epoch: o.lockEpoch as number,
  });
  if (error) {
    const f = failOf(error);
    if (f) return f;
    throw error;
  }
  const r = data as { status: string };
  return r.status === 'ok' ? { ok: true } : { ok: false, code: 'stale_lock_epoch' };
}

export async function editMarkupComment(
  client: Db,
  o: { projectId: string; markupId: string; text: string },
): Promise<{ ok: true } | Fail> {
  const { error } = await client.rpc('edit_markup_comment', {
    p_project: o.projectId,
    p_markup: o.markupId,
    p_text: o.text,
  });
  if (error) {
    const f = failOf(error);
    if (f) return f;
    throw error;
  }
  return { ok: true };
}
