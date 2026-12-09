// EZD-1112 (S08b Controls "Add comment pin ... Pins numbered in order", "Comment pin: Click opens popover: author, time,
// text. Client pins from the share link show in a second color with the client's name", "Resolve / delete comment:
// Author or Edit model"; S08b Permissions "View render, metadata, comments: View projects", "Add comment pin: View
// projects. No edit lock needed"; AC-EZD-1112-1; vault/build/assumptions/EZD-1112.md Settled "Pins"). A render's
// comment pins: read with the member's session (RLS keeps them to the caller's company and project scope) and numbered
// by creation order; written only through the definer functions of 20261208210000_render_comment_write.sql.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../db/database.types';

type Client = SupabaseClient<Database>;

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
};

type Row = {
  id: string;
  pin_xy: number[];
  kind: string;
  text: string;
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

/** The render's pins, oldest first, numbered 1, 2, 3 ... (ties on the time go by id, as the table never reorders). */
export async function readRenderComments(
  client: Client,
  renderId: string,
): Promise<RenderComment[]> {
  const { data, error } = await client
    .from('render_comment')
    .select(
      'id, pin_xy, kind, text, client_name, author_user_id, created_at, resolved, app_user(name, email)',
    )
    .eq('render_id', renderId)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true });
  if (error) throw error;
  return ((data ?? []) as unknown as Row[]).map((r, i) => ({
    id: r.id,
    n: i + 1,
    x: Number(r.pin_xy[0]),
    y: Number(r.pin_xy[1]),
    text: r.text,
    kind: r.kind === 'client' ? 'client' : 'internal',
    author: r.kind === 'client' ? r.client_name : memberName(r.app_user),
    createdAt: r.created_at,
    resolved: r.resolved,
    canModerate: false,
    authorUserId: r.author_user_id,
  }));
}

/** The comments as one viewer sees them: who may resolve or delete each, and no user ids. */
export function forViewer(
  comments: readonly RenderComment[],
  viewer: { appUserId: string | null; editModel: boolean },
): RenderComment[] {
  return comments.map(({ authorUserId, ...c }) => ({
    ...c,
    canModerate:
      viewer.editModel ||
      (viewer.appUserId !== null && authorUserId != null && authorUserId === viewer.appUserId),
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
