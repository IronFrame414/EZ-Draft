// EZD-1204 (S18 Comment, Comment pin, Comment list item, Data shown "Comments with pin positions and replies", Events
// "client.commented", "Notifications to contractor"; S08b Decision 4; Q-0212; Q-0783; 03b rule 11; 13b R14;
// AC-EZD-1204-1; vault/build/assumptions/EZD-1204.md Settled rows): the signed-out client's comments. Only the anon
// definer functions of 20261209230000_client_comments.sql read and write (the client never touches the table):
// client_comments returns the client pins and their threads (never a staff pin), add_client_comment checks the live
// link, the target, the text (1 to 1,000 characters) and the limit (20 per link per hour), and writes the comment, the
// event, the notifications and the review item in one transaction. The token never leaves here and nothing in this
// file logs.
// The office side: readOpenClientComments lists a project's open client pins for the Client comments list (newest
// first), read with the member's session (RLS keeps the company and project scope).
// EZD-1216 (Q-0782; vault/build/assumptions/EZD-1216.md Settled "where it is stored", "What the office sees"): a
// top-level comment may carry the client's pen strokes (up to 50 strokes of 2,000 points, checked here, by the route
// and by the database); with strokes the text may be empty, and the pin is the first point of the first stroke. Both
// reads return the strokes.
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  CLIENT_COMMENT_MAX,
  renderCodeLabel,
  strokesValid,
  type ClientComment,
  type Stroke,
} from '../../components/client/client-page-model';
import { createSessionClient, type SessionCookieJar } from '../auth/supabase-server';
import type { Database } from '../db/database.types';
import { clientSheetFiles, type ClientSheetImage } from '../jobs/client-sheet-images/paths';
import { SIGNED_DOWNLOAD_SECONDS, signedDownloadUrl } from '../storage/objects';
import { hashClientToken, isClientToken } from './token';

type Db = SupabaseClient<Database>;

const SIGNED_OUT_JAR: SessionCookieJar = { getAll: () => [], set: () => {}, isHttps: () => false };

export type ClientCommentsResult = { status: 'active'; comments: ClientComment[] } | { status: 'not_found' };

export async function loadClientComments(token: unknown, opts: { client?: Db } = {}): Promise<ClientCommentsResult> {
  if (!isClientToken(token)) return { status: 'not_found' };
  const db = opts.client ?? createSessionClient(SIGNED_OUT_JAR);
  const { data, error } = await db.rpc('client_comments', { p_token_hash: hashClientToken(token) });
  if (error) throw error;
  const row = data as { comments?: ClientComment[] } | null;
  if (row === null || typeof row !== 'object' || !Array.isArray(row.comments)) return { status: 'not_found' };
  return {
    status: 'active',
    comments: row.comments.map((c) => ({
      id: c.id,
      parentId: c.parentId ?? null,
      renderId: c.renderId ?? null,
      sheet: c.sheet ?? null,
      x: typeof c.x === 'number' ? c.x : null,
      y: typeof c.y === 'number' ? c.y : null,
      text: c.text,
      strokes: strokesValid(c.strokes) ? c.strokes : null,
      byClient: c.byClient === true,
      name: c.name,
      resolved: c.resolved === true,
      createdAt: c.createdAt,
    })),
  };
}

export type ClientCommentInput =
  | { renderId: string; x: number; y: number; text: string }
  | { sheet: string; x: number; y: number; text: string }
  | { parentId: string; text: string }
  | { renderId: string; strokes: Stroke[]; text: string }
  | { sheet: string; strokes: Stroke[]; text: string };

export type PostClientCommentResult =
  | { status: 'created'; id: string; createdAt: string }
  | { status: 'not_found' }
  | { status: 'invalid' }
  | { status: 'throttled' };

export async function postClientComment(
  token: unknown,
  input: ClientCommentInput,
  opts: { client?: Db } = {},
): Promise<PostClientCommentResult> {
  if (!isClientToken(token)) return { status: 'not_found' };
  const text = input.text.trim();
  const strokes = 'strokes' in input ? input.strokes : null;
  if (strokes !== null && !strokesValid(strokes)) return { status: 'invalid' };
  if (text.length > CLIENT_COMMENT_MAX || (text.length < 1 && strokes === null)) return { status: 'invalid' };
  const db = opts.client ?? createSessionClient(SIGNED_OUT_JAR);
  const pin = 'x' in input ? { x: input.x, y: input.y } : null;
  // The generated types have no null for the optional arguments; the function reads null as "not given".
  const { data, error } = await db.rpc('add_client_comment', {
    p_token_hash: hashClientToken(token),
    p_render: ('renderId' in input ? input.renderId : null) as string,
    p_sheet: ('sheet' in input ? input.sheet : null) as string,
    p_parent: ('parentId' in input ? input.parentId : null) as string,
    p_x: (pin?.x ?? null) as number,
    p_y: (pin?.y ?? null) as number,
    p_text: text,
    ...(strokes !== null ? { p_strokes: strokes } : {}),
  });
  if (error) {
    if (error.code === '22P02') return { status: 'invalid' };
    throw error;
  }
  const row = (data ?? {}) as { status?: string; id?: string; createdAt?: string };
  if (row.status === 'created') return { status: 'created', id: row.id ?? '', createdAt: row.createdAt ?? '' };
  if (row.status === 'invalid' || row.status === 'throttled') return { status: row.status };
  return { status: 'not_found' };
}

/** One row of the office Client comments list. */
export type OpenClientComment = {
  id: string;
  /** "K-01" (or the raw code, else the render's name) for a render pin; null for a sheet pin or a render with neither. */
  renderCode: string | null;
  renderId: string | null;
  /** S08b at the render, for a render pin; null for a sheet pin. */
  href: string | null;
  sheet: string | null;
  /** The pin's number among the target's client pins, as the client page numbers them. */
  n: number;
  x: number;
  y: number;
  clientName: string;
  text: string;
  /** EZD-1216: the client's pen strokes (fractions 0-1 of the image), or null. */
  strokes?: Stroke[] | null;
  createdAt: string;
  /** A sheet pin's page image from that send (a short-lived signed link), or null (a render pin, or no image). */
  image: { src: string; width: number; height: number } | null;
};

type OfficeRow = {
  id: string;
  kind: string;
  render_id: string | null;
  sheet_number: string | null;
  sent_package_id: string | null;
  pin_xy: number[] | null;
  client_name: string | null;
  text: string;
  strokes: unknown;
  resolved: boolean;
  created_at: string;
  render: { code: string | null; name: string | null } | null;
};

type SheetImages = { dir: string; sheets: ClientSheetImage[] };

/** The send's sheet images (the newest done client_sheet_images job's result), or null. */
async function sheetImagesOf(client: Db, projectId: string, sendId: string): Promise<SheetImages | null> {
  const { data, error } = await client
    .from('job')
    .select('result')
    .eq('project_id', projectId)
    .eq('kind', 'client_sheet_images')
    .eq('status', 'done')
    .eq('payload->>sentPackageId', sendId)
    .order('updated_at', { ascending: false })
    .limit(1);
  if (error) throw error;
  const result = data?.[0]?.result as Partial<SheetImages> | null | undefined;
  if (!result || typeof result.dir !== 'string' || !Array.isArray(result.sheets)) return null;
  return { dir: result.dir, sheets: result.sheets };
}

/** The sheet's page image of that send, signed under the member's session (storage_exports_client_sheet_comment_select). */
async function sheetImage(
  client: Db,
  images: SheetImages | null,
  sheet: string,
): Promise<OpenClientComment['image']> {
  if (images === null) return null;
  const i = images.sheets.findIndex((s) => s.number === sheet);
  if (i < 0) return null;
  try {
    const src = await signedDownloadUrl(
      client,
      { bucket: 'exports', path: clientSheetFiles(images.dir, i).image },
      { expiresIn: SIGNED_DOWNLOAD_SECONDS },
    );
    return { src, width: images.sheets[i]!.width, height: images.sheets[i]!.height };
  } catch {
    // A file that is gone or not signable leaves the row with its text only.
    return null;
  }
}

/** The project's open client pins, newest first, each numbered as the screen it opens numbers it. */
export async function readOpenClientComments(client: Db, projectId: string): Promise<OpenClientComment[]> {
  // Every top-level pin is read, staff pins too: a render row's number is the pin's S08b number (S08b numbers every
  // pin on the render, EZD-1112), so the row and the render view agree. Sheet pins are client pins only.
  const { data, error } = await client
    .from('render_comment')
    .select(
      'id, kind, render_id, sheet_number, sent_package_id, pin_xy, client_name, text, strokes, resolved, created_at, render(code, name)',
    )
    .eq('project_id', projectId)
    .is('parent_id', null)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true });
  if (error) throw error;
  const rows = (data ?? []) as unknown as OfficeRow[];
  const counts = new Map<string, number>();
  const out: OpenClientComment[] = [];
  for (const r of rows) {
    const key = r.render_id !== null ? `r:${r.render_id}` : `s:${r.sent_package_id}:${r.sheet_number}`;
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    if (r.kind !== 'client' || r.resolved || r.pin_xy === null) continue;
    const code = r.render?.code ?? null;
    out.push({
      id: r.id,
      renderCode: code === null ? (r.render?.name?.trim() || null) : (renderCodeLabel(code) ?? code),
      renderId: r.render_id,
      href:
        r.render_id === null
          ? null
          : `/projects/${encodeURIComponent(projectId)}/renders/${encodeURIComponent(r.render_id)}`,
      sheet: r.sheet_number,
      n,
      x: Number(r.pin_xy[0]),
      y: Number(r.pin_xy[1]),
      clientName: r.client_name ?? '',
      text: r.text,
      strokes: strokesValid(r.strokes) ? r.strokes : null,
      createdAt: r.created_at,
      image: null,
    });
  }
  // The sheet rows' page images: one read per send, all started together (CLAUDE.md rule 11).
  const sends = [
    ...new Set(rows.filter((r) => r.sheet_number !== null && !r.resolved).map((r) => r.sent_package_id ?? '')),
  ].filter((id) => id !== '');
  const imagesBySend = new Map(
    await Promise.all(sends.map(async (id) => [id, await sheetImagesOf(client, projectId, id)] as const)),
  );
  const sendOf = new Map(rows.map((r) => [r.id, r.sent_package_id]));
  await Promise.all(
    out.map(async (c) => {
      if (c.sheet === null) return;
      c.image = await sheetImage(client, imagesBySend.get(sendOf.get(c.id) ?? '') ?? null, c.sheet);
    }),
  );
  return out.reverse();
}
