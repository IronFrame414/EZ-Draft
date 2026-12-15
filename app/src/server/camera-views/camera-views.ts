// EZD-1006 (S07 Controls "Save view", "Saved view row", "Saved view rename / delete / update"; 03c camera_view;
// vault/build/assumptions/EZD-1006.md Settled rows; 20261206170000_camera_view.sql): a project's saved views, read and
// written under the caller's session (RLS: company, project scope, and Edit model for writes). A thumbnail is WebP
// under 40,960 bytes, stored at media `<tenant>/<project>/views/<view>/<uuid>.webp` with a new name on each capture
// (uploads never overwrite); the old one is removed after the row points at the new one. A thumbnail that fails to
// store leaves the view without one; the failure is reported and the save stands.
import { z } from 'zod';
import type { Database } from '../db/database.types';
import type { DbClient } from '../storage/objects';
import { removeObject, signedDownloadUrl, uploadObject } from '../storage/objects';
import { errorType } from '../errors/fingerprint';
import { reportError } from '../errors/report';

export const VIEW_NAME_MAX = 80;
export const VIEW_THUMB_MAX_BYTES = 40960;
const VIEW_THUMB_TYPE = 'image/webp';

const finite = z.number().finite();
const xyz = z.tuple([finite, finite, finite]);

export const cameraSchema = z
  .object({
    mode: z.enum(['orbit', 'walk', 'ortho']),
    position: xyz,
    target: xyz,
    up: xyz,
    fov: finite.gt(0).lt(180),
    halfHeight: finite.gt(0).nullable(),
    eyeHeight: finite.gt(0).nullable(),
  })
  .strict()
  .refine((c) => (c.mode === 'ortho') === (c.halfHeight !== null))
  .refine((c) => (c.mode === 'walk') === (c.eyeHeight !== null))
  .refine((c) => Math.hypot(...c.up) > 0);

export type CameraInput = z.infer<typeof cameraSchema>;

export const viewNameSchema = z
  .string()
  .transform((s) => s.trim())
  .pipe(z.string().min(1).max(VIEW_NAME_MAX));

export type CameraViewJson = CameraInput & {
  id: string;
  name: string;
  thumbUrl: string | null;
};

export type CameraViewRefusal = 'project_not_found' | 'view_not_found' | 'permission_denied';
// EZD-2120: a delete without force of a view that renders use (a client gallery's renders are render rows too).
export type CameraViewInUse = { ok: false; code: 'view_in_use'; renders: number };
export type CameraViewResult<T> =
  { ok: true; tenantId: string; value: T } | { ok: false; code: CameraViewRefusal };

type Row = {
  id: string;
  tenant_id: string;
  project_id: string;
  name: string;
  mode: string;
  position: number[];
  target: number[];
  up: number[];
  fov: number;
  half_height: number | null;
  eye_height: number | null;
  thumb_path: string | null;
};

const COLUMNS =
  'id, tenant_id, project_id, name, mode, position, target, up, fov, half_height, eye_height, thumb_path';

const LOCATION = 'server/camera-views';

async function report(code: string, e: unknown): Promise<void> {
  try {
    await reportError(new Error(code), {
      source: 'function',
      location: LOCATION,
      tags: { 'ezd.cause': errorType(e) },
    });
  } catch {
    /* reportError never throws; guarded as route-failure.ts does */
  }
}

// A WebP file (RIFF....WEBP) of 1 to 40,959 bytes.
export function isViewThumb(bytes: Uint8Array): boolean {
  if (bytes.length < 12 || bytes.length >= VIEW_THUMB_MAX_BYTES) return false;
  const tag = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  return tag(0) === 'RIFF' && tag(8) === 'WEBP';
}

// Base64 to bytes; null when the text is not base64.
export function decodeThumb(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text) || text.length % 4 !== 0) return null;
  return new Uint8Array(Buffer.from(text, 'base64'));
}

const isRefused = (error: { code?: string } | null) => error?.code === '42501';

async function projectTenant(client: DbClient, projectId: string): Promise<string | null> {
  const { data, error } = await client
    .from('project')
    .select('tenant_id')
    .eq('id', projectId)
    .maybeSingle();
  if (error) throw error;
  return data === null ? null : (data.tenant_id as string);
}

async function thumbUrl(client: DbClient, path: string | null): Promise<string | null> {
  if (path === null) return null;
  try {
    return await signedDownloadUrl(client, { bucket: 'media', path });
  } catch {
    return null;
  }
}

async function toJson(client: DbClient, row: Row): Promise<CameraViewJson> {
  const xyzOf = (v: number[]) => [v[0], v[1], v[2]] as [number, number, number];
  return {
    id: row.id,
    name: row.name,
    mode: row.mode as CameraInput['mode'],
    position: xyzOf(row.position),
    target: xyzOf(row.target),
    up: xyzOf(row.up),
    fov: row.fov,
    halfHeight: row.half_height,
    eyeHeight: row.eye_height,
    thumbUrl: await thumbUrl(client, row.thumb_path),
  };
}

const cameraColumns = (c: CameraInput) => ({
  mode: c.mode,
  position: [...c.position],
  target: [...c.target],
  up: [...c.up],
  fov: c.fov,
  half_height: c.halfHeight,
  eye_height: c.eyeHeight,
});

// Stores the thumbnail and points the row at it; the row as it is after. Any failure keeps the row as it was.
async function attachThumb(client: DbClient, row: Row, bytes: Uint8Array | null): Promise<Row> {
  if (bytes === null) return row;
  const path = `${row.tenant_id}/${row.project_id}/views/${row.id}/${crypto.randomUUID()}.webp`;
  try {
    await uploadObject(client, { bucket: 'media', path }, bytes, VIEW_THUMB_TYPE);
  } catch (e) {
    await report('camera_view_thumb_upload_failed', e);
    return row;
  }
  const { data, error } = await client
    .from('camera_view')
    .update({ thumb_path: path })
    .eq('id', row.id)
    .select(COLUMNS)
    .maybeSingle();
  if (error || data === null) {
    await report('camera_view_thumb_path_failed', error);
    await dropThumb(client, path);
    return row;
  }
  await dropThumb(client, row.thumb_path);
  return data as Row;
}

async function dropThumb(client: DbClient, path: string | null): Promise<void> {
  if (path === null) return;
  try {
    await removeObject(client, { bucket: 'media', path });
  } catch (e) {
    await report('camera_view_thumb_remove_failed', e);
  }
}

export async function listCameraViews(
  client: DbClient,
  projectId: string,
): Promise<CameraViewResult<CameraViewJson[]>> {
  const tenantId = await projectTenant(client, projectId);
  if (tenantId === null) return { ok: false, code: 'project_not_found' };
  const { data, error } = await client
    .from('camera_view')
    .select(COLUMNS)
    .eq('project_id', projectId)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true });
  if (error) throw error;
  const views = await Promise.all((data as Row[]).map((r) => toJson(client, r)));
  return { ok: true, tenantId, value: views };
}

export async function createCameraView(
  client: DbClient,
  input: {
    projectId: string;
    name: string;
    camera: CameraInput;
    thumbnail: Uint8Array | null;
    appUserId: string;
  },
): Promise<CameraViewResult<CameraViewJson>> {
  const tenantId = await projectTenant(client, input.projectId);
  if (tenantId === null) return { ok: false, code: 'project_not_found' };
  const { data, error } = await client
    .from('camera_view')
    .insert({
      tenant_id: tenantId,
      project_id: input.projectId,
      name: input.name,
      created_by: input.appUserId,
      ...cameraColumns(input.camera),
    })
    .select(COLUMNS)
    .single();
  if (error) {
    if (isRefused(error)) return { ok: false, code: 'permission_denied' };
    throw error;
  }
  const row = await attachThumb(client, data as Row, input.thumbnail);
  return { ok: true, tenantId, value: await toJson(client, row) };
}

async function updateView(
  client: DbClient,
  projectId: string,
  viewId: string,
  patch: Database['public']['Tables']['camera_view']['Update'],
): Promise<{ ok: true; row: Row; before: Row } | { ok: false; code: CameraViewRefusal }> {
  const tenantId = await projectTenant(client, projectId);
  if (tenantId === null) return { ok: false, code: 'project_not_found' };
  const { data: before, error: readError } = await client
    .from('camera_view')
    .select(COLUMNS)
    .eq('id', viewId)
    .eq('project_id', projectId)
    .maybeSingle();
  if (readError) throw readError;
  if (before === null) return { ok: false, code: 'view_not_found' };
  const { data, error } = await client
    .from('camera_view')
    .update(patch)
    .eq('id', viewId)
    .eq('project_id', projectId)
    .select(COLUMNS)
    .maybeSingle();
  if (error) {
    if (isRefused(error)) return { ok: false, code: 'permission_denied' };
    throw error;
  }
  // RLS hides the row from an update without Edit model: nothing changed.
  if (data === null) return { ok: false, code: 'permission_denied' };
  return { ok: true, row: data as Row, before: before as Row };
}

export async function renameCameraView(
  client: DbClient,
  input: { projectId: string; viewId: string; name: string },
): Promise<CameraViewResult<CameraViewJson>> {
  const r = await updateView(client, input.projectId, input.viewId, { name: input.name });
  if (!r.ok) return r;
  return { ok: true, tenantId: r.row.tenant_id, value: await toJson(client, r.row) };
}

export async function overwriteCameraView(
  client: DbClient,
  input: { projectId: string; viewId: string; camera: CameraInput; thumbnail: Uint8Array | null },
): Promise<CameraViewResult<CameraViewJson>> {
  const r = await updateView(client, input.projectId, input.viewId, cameraColumns(input.camera));
  if (!r.ok) return r;
  const row = await attachThumb(client, r.row, input.thumbnail);
  return { ok: true, tenantId: row.tenant_id, value: await toJson(client, row) };
}

// EZD-2120 (S07 "Saved view rename / delete / update": "Warn if a render or client gallery uses the view"): the number
// of the project's renders made from the view, read under the caller's session. A client gallery shows render rows,
// so this one count covers both.
export async function countViewRenders(
  client: DbClient,
  input: { projectId: string; viewId: string },
): Promise<number> {
  const { count, error } = await client
    .from('render')
    .select('id', { count: 'exact', head: true })
    .eq('project_id', input.projectId)
    .eq('camera_view_id', input.viewId);
  if (error) throw error;
  return count ?? 0;
}

// Without force, a view that renders use is not deleted: the answer is view_in_use with the count (EZD-2120). With
// force, or when no render uses it, the row goes; each render keeps its camera in inputs and its camera_view_id
// becomes null (render.camera_view_id on delete set null).
export async function deleteCameraView(
  client: DbClient,
  input: { projectId: string; viewId: string; force?: boolean },
): Promise<CameraViewResult<null> | CameraViewInUse> {
  const tenantId = await projectTenant(client, input.projectId);
  if (tenantId === null) return { ok: false, code: 'project_not_found' };
  if (input.force !== true) {
    const renders = await countViewRenders(client, input);
    if (renders > 0) return { ok: false, code: 'view_in_use', renders };
  }
  const { data, error } = await client
    .from('camera_view')
    .delete()
    .eq('id', input.viewId)
    .eq('project_id', input.projectId)
    .select('id, thumb_path');
  if (error) {
    if (isRefused(error)) return { ok: false, code: 'permission_denied' };
    throw error;
  }
  const gone = data as { id: string; thumb_path: string | null }[];
  if (gone.length === 0) return { ok: false, code: 'view_not_found' };
  await dropThumb(client, gone[0]!.thumb_path);
  return { ok: true, tenantId, value: null };
}
