// EZD-1105 (AC-EZD-1105-1 "... saves a render record at cost 0"; 13b R30 "A browser path-traced image is saved as a
// Photoreal render at cost $0 that needs review."; vault/build/assumptions/EZD-1105.md Settled "Saving the result";
// 20261209140000_render_device.sql). A render traced in the member's own browser:
// - startDeviceRender: the row (public.start_device_render, the member's session): tier photoreal, running, no job,
//   ran_on 'device', price $0.00, inputs.source 'device'. The server sets tier and cost; the browser never sends them.
// - deviceRenderUploaded + completeDeviceRender: once full.png is in storage (written through the server-signed
//   upload), EZD-1101's completion with the secret key: the PNG is read back and checked, the 1600 px preview and the
//   400 px thumbnail are written beside it, then running -> needs_review with the three paths. The database charges it
//   $0.00 and nothing from the allowance; the render_finished trigger opens EZD-1110's review item.
// - failDeviceRender: running -> failed (never charged) when the upload could not be made.
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import type { Database, Json } from '../db/database.types';
import { createJobsDbClient } from '../jobs/db';
import { RENDERS_BUCKET, renderFiles } from './paths';

type Client = SupabaseClient<Database>;

/** The settled output's long edge (Settled "What it renders": "the angle's aspect at 1600 px long edge"). */
export const DEVICE_LONG_EDGE = 1600;
/** The largest full.png the completion reads (an RGBA 1600 x 1600 PNG is under 10 MB). */
export const DEVICE_MAX_BYTES = 12 * 1024 * 1024;

export type DeviceRenderRequest = {
  projectId: string;
  cameraViewId: string | null;
  style: string | null;
  inputs: Record<string, unknown>;
  visibleObjectIds: string[];
  designOptionId: string | null;
};

export type StartDeviceResult =
  | { ok: true; renderId: string; renderNo: number; tenantId: string }
  | {
      ok: false;
      code:
        | 'permission_denied'
        | 'invalid_input'
        | 'project_not_found'
        | 'camera_view_not_found'
        | 'design_option_not_found';
    };

export type DeviceRefusal =
  'permission_denied' | 'render_not_found' | 'render_not_running' | 'render_file_missing';

const NOT_FOUND = [
  'project_not_found',
  'camera_view_not_found',
  'design_option_not_found',
] as const;

function asRecord(data: Json | null): Record<string, unknown> {
  if (data === null || typeof data !== 'object' || Array.isArray(data))
    throw new Error('render_rpc_no_answer');
  return data as Record<string, unknown>;
}

export async function startDeviceRender(
  client: Client,
  req: DeviceRenderRequest,
): Promise<StartDeviceResult> {
  const { data, error } = await client.rpc('start_device_render', {
    p_project: req.projectId,
    p_camera_view: req.cameraViewId as string,
    p_style: req.style as string,
    p_inputs: req.inputs as Json,
    p_visible_object_ids: req.visibleObjectIds,
    p_design_option: req.designOptionId as string,
  });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    if (error.code === '22023' || error.code === '22P02')
      return { ok: false, code: 'invalid_input' };
    if (error.code === 'P0002') {
      return { ok: false, code: NOT_FOUND.find((c) => c === error.message) ?? 'project_not_found' };
    }
    throw error;
  }
  const row = asRecord(data);
  return {
    ok: true,
    renderId: String(row.render_id),
    renderNo: Number(row.render_no),
    tenantId: String(row.tenant_id),
  };
}

function refusal(error: { code?: string; message: string }): DeviceRefusal | null {
  if (error.code === '42501') return 'permission_denied';
  if (error.code === '22023') return 'render_not_running';
  if (error.code === 'P0002')
    return error.message === 'render_file_missing' ? 'render_file_missing' : 'render_not_found';
  if (error.code === '22P02') return 'render_not_found';
  return null;
}

export type DeviceRenderRef = {
  renderId: string;
  renderNo: number;
  tenantId: string;
  projectId: string;
};

/** The caller's own running device render whose full.png is in storage (checked under the member's session). */
export async function deviceRenderUploaded(
  client: Client,
  renderId: string,
): Promise<{ ok: true; ref: DeviceRenderRef } | { ok: false; code: DeviceRefusal }> {
  const { data, error } = await client.rpc('device_render_uploaded', { p_render: renderId });
  if (error) {
    const code = refusal(error);
    if (code === null) throw error;
    return { ok: false, code };
  }
  const row = asRecord(data);
  return {
    ok: true,
    ref: {
      renderId: String(row.render_id),
      renderNo: Number(row.render_no),
      tenantId: String(row.tenant_id),
      projectId: String(row.project_id),
    },
  };
}

export async function failDeviceRender(
  client: Client,
  renderId: string,
): Promise<{ ok: true } | { ok: false; code: DeviceRefusal }> {
  const { error } = await client.rpc('fail_device_render', { p_render: renderId });
  if (error) {
    const code = refusal(error);
    if (code === null) throw error;
    return { ok: false, code };
  }
  return { ok: true };
}

export type CompleteDeviceResult =
  | { ok: true; outputPath: string; previewPath: string; thumbPath: string }
  | { ok: false; code: 'render_image_unreadable' | 'render_not_running' };

/**
 * The completion, with the secret key, after deviceRenderUploaded vouched for the caller. A file that is not a PNG, is
 * too large or larger than the settled size fails the render (uncharged) and is answered render_image_unreadable.
 */
export async function completeDeviceRender(
  ref: DeviceRenderRef,
  db: Client = createJobsDbClient(),
): Promise<CompleteDeviceResult> {
  const files = renderFiles(ref, 'image/png');
  const storage = db.storage.from(RENDERS_BUCKET);
  const read = await storage.download(files.full);
  let bytes: Uint8Array | null = null;
  if (!read.error) bytes = new Uint8Array(await read.data.arrayBuffer());
  let ok = bytes !== null && bytes.byteLength > 0 && bytes.byteLength <= DEVICE_MAX_BYTES;
  if (ok && bytes !== null) {
    try {
      const meta = await sharp(bytes).metadata();
      ok =
        meta.format === 'png' &&
        typeof meta.width === 'number' &&
        typeof meta.height === 'number' &&
        Math.max(meta.width, meta.height) <= DEVICE_LONG_EDGE;
    } catch {
      ok = false;
    }
  }
  if (!ok || bytes === null) {
    const failed = await db
      .from('render')
      .update({ status: 'failed', error_text: 'render_image_unreadable' })
      .eq('tenant_id', ref.tenantId)
      .eq('id', ref.renderId)
      .eq('ran_on', 'device')
      .eq('status', 'running');
    if (failed.error) throw failed.error;
    return { ok: false, code: 'render_image_unreadable' };
  }
  const { renderCopies } = await import('./copies');
  const copies = await renderCopies(bytes);
  for (const [path, data] of [
    [files.preview, copies.preview.bytes],
    [files.thumb, copies.thumb.bytes],
  ] as const) {
    const { error } = await storage.upload(path, data, { contentType: 'image/jpeg', upsert: true });
    if (error) throw new Error('storage_unavailable');
  }
  const finished = await db
    .from('render')
    .update({
      status: 'needs_review',
      output_path: files.full,
      preview_path: files.preview,
      thumb_path: files.thumb,
    })
    .eq('tenant_id', ref.tenantId)
    .eq('project_id', ref.projectId)
    .eq('id', ref.renderId)
    .eq('ran_on', 'device')
    .eq('status', 'running')
    .select('id');
  if (finished.error) throw finished.error;
  if ((finished.data ?? []).length !== 1) return { ok: false, code: 'render_not_running' };
  return { ok: true, outputPath: files.full, previewPath: files.preview, thumbPath: files.thumb };
}
