// EZD-1112 (S08b Controls "Add comment pin ... Pins numbered in order", "Comment pin: Click opens popover: author, time,
// text. Client pins from the share link show in a second color with the client's name", "Resolve / delete comment:
// Author or Edit model"; S08b Permissions "View render, metadata, comments: View projects", "Add comment pin: View
// projects. No edit lock needed"; AC-EZD-1112-1; vault/build/assumptions/EZD-1112.md Settled "Pins"). A render's
// comment pins: read with the member's session (RLS keeps them to the caller's company and project scope) and numbered
// by creation order; written only through the definer functions of 20261208210000_render_comment_write.sql.
// EZD-1204 (S08b Decision 4; S18 Comment list item "Clients can reply in a thread"; Q-0783; assumptions EZD-1204
// Settled "Client pins in S08b"): replies (one level deep, no pin) hang under their pin and take no number; a member
// replies only in a client pin's thread (public.reply_render_comment, 20261209230000_client_comments.sql).
// EZD-1216 (AC-EZD-1216-2; Q-0782): a client pin may carry the client's pen strokes (fractions 0-1 of the image), drawn
// on the render in the client colour.
import type { SupabaseClient } from '@supabase/supabase-js';
import { strokesValid, type Stroke } from '../../components/client/pen';
import type { Database } from '../db/database.types';

type Client = SupabaseClient<Database>;

/** A reply in a pin's thread: no pin and no number. */
export type RenderCommentReply = {
  id: string;
  text: string;
  kind: 'internal' | 'client';
  /** The member's name, or the client's name for a client reply; null for a member who is gone. */
  author: string | null;
  createdAt: string;
  /** Whether the viewer may delete it (its author, or Edit model). */
  canModerate: boolean;
  /** Server only: removed by forViewer before the reply leaves the server. */
  authorUserId?: string | null;
};

export type RenderComment = {
  id: string;
  /** The pin's number on its render: 1 for the oldest pin, in creation order. */
  n: number;
  /** Fractions 0-1 of the image, from its left and top edges. */
  x: number;
  y: number;
  text: string;
  kind: 'internal' | 'client';
  /** The member's name, or the client's name for a client pin; null for a member who is gone. */
  author: string | null;
  createdAt: string;
  resolved: boolean;
  /** Whether the viewer may resolve or delete it (its author, or Edit model). */
  canModerate: boolean;
  /** Server only: removed by forViewer before the comment leaves the server. */
  authorUserId?: string | null;
  /** The thread under the pin, oldest first (EZD-1204); none when absent. */
  replies?: RenderCommentReply[];
  /** The client's pen strokes (EZD-1216); none when absent. */
  strokes?: Stroke[];
};

type Row = {
  id: string;
  parent_id: string | null;
  pin_xy: number[] | null;
  kind: string;
  text: string;
  strokes?: unknown;
  client_name: string | null;
  author_user_id: string | null;
  created_at: string;
  resolved: boolean;
  app_user: { name: string | null; email: string | null } | null;
};

/** A member's name, or their email when they have none (as the event log names them); null for a member who is gone. */
function memberName(u: Row['app_user']): string | null {
  if (u === null) return null;
  const name = u.name?.trim() ?? '';
  return name === '' ? u.email : name;
}

/** The render's pins, oldest first, numbered 1, 2, 3 ... (ties on the time go by id, as the table never reorders),
 * each with its replies. */
export async function readRenderComments(
  client: Client,
  renderId: string,
): Promise<RenderComment[]> {
  const { data, error } = await client
    .from('render_comment')
    .select(
      'id, parent_id, pin_xy, kind, text, strokes, client_name, author_user_id, created_at, resolved, app_user(name, email)',
    )
    .eq('render_id', renderId)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true });
  if (error) throw error;
  const rows = (data ?? []) as unknown as Row[];
  const authorOf = (r: Row) => (r.kind === 'client' ? r.client_name : memberName(r.app_user));
  const pins: RenderComment[] = rows
    .filter((r) => r.parent_id === null && r.pin_xy !== null)
    .map((r, i) => ({
      id: r.id,
      n: i + 1,
      x: Number(r.pin_xy![0]),
      y: Number(r.pin_xy![1]),
      text: r.text,
      kind: r.kind === 'client' ? 'client' : 'internal',
      author: authorOf(r),
      createdAt: r.created_at,
      resolved: r.resolved,
      canModerate: false,
      authorUserId: r.author_user_id,
      replies: [],
      ...(r.kind === 'client' && strokesValid(r.strokes) ? { strokes: r.strokes } : {}),
    }));
  const byId = new Map(pins.map((c) => [c.id, c]));
  for (const r of rows) {
    if (r.parent_id === null) continue;
    byId.get(r.parent_id)?.replies?.push({
      id: r.id,
      text: r.text,
      kind: r.kind === 'client' ? 'client' : 'internal',
      author: authorOf(r),
      createdAt: r.created_at,
      canModerate: false,
      authorUserId: r.author_user_id,
    });
  }
  return pins;
}

/** The comments as one viewer sees them: who may resolve or delete each, and no user ids. */
export function forViewer(
  comments: readonly RenderComment[],
  viewer: { appUserId: string | null; editModel: boolean },
): RenderComment[] {
  const may = (authorUserId: string | null | undefined) =>
    viewer.editModel ||
    (viewer.appUserId !== null && authorUserId != null && authorUserId === viewer.appUserId);
  return comments.map(({ authorUserId, replies, ...c }) => ({
    ...c,
    canModerate: may(authorUserId),
    replies: (replies ?? []).map(({ authorUserId: replyAuthor, ...r }) => ({
      ...r,
      canModerate: may(replyAuthor),
    })),
  }));
}

export type CommentWriteResult<T> =
  ({ ok: true } & T) | { ok: false; code: 'permission_denied' | 'not_found' | 'invalid_input' };

function refusal(error: {
  code?: string;
}): { ok: false; code: 'permission_denied' | 'not_found' | 'invalid_input' } | null {
  if (error.code === '42501') return { ok: false, code: 'permission_denied' };
  if (error.code === '22023') return { ok: false, code: 'invalid_input' };
  if (error.code === 'P0002' || error.code === '22P02') return { ok: false, code: 'not_found' };
  return null;
}

/** Add an internal pin at (x, y) on the render, by the caller (public.create_render_comment). */
export async function createRenderComment(
  client: Client,
  renderId: string,
  pin: { x: number; y: number; text: string },
): Promise<CommentWriteResult<{ id: string; createdAt: string }>> {
  const { data, error } = await client.rpc('create_render_comment', {
    p_render: renderId,
    p_x: pin.x,
    p_y: pin.y,
    p_text: pin.text,
  });
  if (error) {
    const r = refusal(error);
    if (r) return r;
    throw error;
  }
  const row = (data ?? {}) as { id?: string; created_at?: string };
  return { ok: true, id: row.id ?? '', createdAt: row.created_at ?? '' };
}

/** A member's reply in a client pin's thread (public.reply_render_comment: View projects, no lock). */
export async function replyRenderComment(
  client: Client,
  parentId: string,
  text: string,
): Promise<CommentWriteResult<{ id: string; createdAt: string }>> {
  const { data, error } = await client.rpc('reply_render_comment', { p_parent: parentId, p_text: text });
  if (error) {
    const r = refusal(error);
    if (r) return r;
    throw error;
  }
  const row = (data ?? {}) as { id?: string; created_at?: string };
  return { ok: true, id: row.id ?? '', createdAt: row.created_at ?? '' };
}

/** Mark a pin resolved or open (public.set_render_comment_resolved: its author, or Edit model). */
export async function setRenderCommentResolved(
  client: Client,
  commentId: string,
  resolved: boolean,
): Promise<CommentWriteResult<{ resolved: boolean }>> {
  const { error } = await client.rpc('set_render_comment_resolved', {
    p_comment: commentId,
    p_resolved: resolved,
  });
  if (error) {
    const r = refusal(error);
    if (r) return r;
    throw error;
  }
  return { ok: true, resolved };
}

/** Delete a pin for good (public.delete_render_comment: its author, or Edit model). */
export async function deleteRenderComment(
  client: Client,
  commentId: string,
): Promise<CommentWriteResult<Record<never, never>>> {
  const { error } = await client.rpc('delete_render_comment', { p_comment: commentId });
  if (error) {
    const r = refusal(error);
    if (r) return r;
    throw error;
  }
  return { ok: true };
}
