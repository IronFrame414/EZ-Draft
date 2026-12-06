// EZD-906 (S11 Convert layer "Sends recognized objects on the layer ... to Import review. Original layer stays as
// reference"; S11 Tool: Convert "Click or box-select reference entities to convert. Goes through Import review";
// R26 R25 "converted with the same detector as Polycam imports, after the user maps layers to walls, doors and
// windows"; vault/build/assumptions/EZD-906.md Settled "How a conversion starts", "Where converted walls land",
// "Convert tool"): converting part of an architect reference into model objects.
//
// - startReferenceConversion (the convert route, under the member's session, so RLS decides what is seen): checks the
//   reference version is ready and every named layer is one of its layers, and builds the import job's payload. The
//   job is the same import job as EZD-306's (kind import, same session and Import review), naming the version's
//   stored DXF (source_file) with the chosen layers and picked entities. The browser never parses the DXF.
// - detectReference (inside the import job): reads the stored DXF with the reference converter's own reader
//   (readReferenceEntities), so a picked entity's index is its record index in EZD-901a's layer buffer for model space.
//   It keeps the chosen layers' entities and the picked ones, moves them by the reference's alignment (EZD-903: a file
//   point p goes to R(rotation) p + offset; lengths are already model inches from the file's units) and runs EZD-302's
//   detector, so Import review and Finish put the items exactly over the reference as drawn. Only lines, arcs and
//   polylines are read, as EZD-302's reader does.
// - Picks travel as inclusive index ranges per layer. A selection that would make the payload larger than the job
//   payload limit (16,384 bytes) is written as JSON to the jobs bucket beside the reference's files, and the payload
//   carries only its Storage path (Settled "How a conversion starts"); the job reads it back, only from inside its own
//   company and project. A stored selection over SELECTION_MAX_BYTES is refused.
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import {
  DXF_LAYER_NAME_MAX,
  DXF_LAYER_ROLES,
  DXF_LAYERS_MAX,
  type DxfLayerChoice,
  type DxfLayerRole,
} from '../../lib/imports/dxf-layers';
import type { Database } from '../db/database.types';
import { MAX_PAYLOAD_BYTES } from '../jobs/payload-limit';
import { readObject } from '../storage/objects';
import { detectPolycamDxf, type Detection, type LayerMap } from '../jobs/polycam-dxf/detect';
import type { DxfDrawing, Pt } from '../jobs/polycam-dxf/read-dxf';
import { readReferenceEntities, type ReferenceEntity } from '../jobs/reference-dxf/convert';

/** A layer buffer holds at most this many records (far above any real drawing; bounds the ranges). */
export const REFERENCE_INDEX_MAX = 10_000_000;
/** Ranges one pick may carry. */
export const REFERENCE_RANGES_MAX = 4000;

const layerName = z.string().min(1).max(DXF_LAYER_NAME_MAX);
const role = z.enum(DXF_LAYER_ROLES);
const index = z.number().int().min(0).max(REFERENCE_INDEX_MAX);

/** Picked entities of one layer: inclusive [first, last] record index ranges in its model-space buffer. */
export const referencePickSchema = z.strictObject({
  layer: layerName,
  role,
  ranges: z
    .array(z.tuple([index, index]).refine(([a, b]) => a <= b))
    .min(1)
    .max(REFERENCE_RANGES_MAX),
});
export type ReferencePick = z.infer<typeof referencePickSchema>;

/** A stored selection is at most this large (a box over a whole large drawing stays well under it). */
export const SELECTION_MAX_BYTES = 2 * 1024 * 1024;

export const referencePicksSchema = z.array(referencePickSchema).max(DXF_LAYERS_MAX);

const uniqueLayers = (list: Array<{ name?: string; layer?: string }>) =>
  new Set(list.map((l) => l.name ?? l.layer)).size === list.length;

/** The convert route's body: whole layers, picked entities, or both; at least one. */
export const referenceConvertBodySchema = z
  .strictObject({
    layers: z
      .array(z.strictObject({ name: layerName, role }))
      .max(DXF_LAYERS_MAX)
      .refine(uniqueLayers)
      .default([]),
    picks: z.array(referencePickSchema).max(DXF_LAYERS_MAX).refine(uniqueLayers).default([]),
  })
  .refine((b) => b.layers.length + b.picks.length > 0);
export type ReferenceConvertBody = z.infer<typeof referenceConvertBodySchema>;

/** The import job's payload entry for a reference conversion (ImportPayload.reference). */
export const importReferenceSchema = z.strictObject({
  sourceFileId: z.uuid(),
  referenceDrawingId: z.uuid(),
  layers: z.array(z.strictObject({ name: layerName, role })).max(DXF_LAYERS_MAX),
  picks: referencePicksSchema,
  // The picks stored in Storage when they did not fit the payload (picks is then empty).
  selection: z
    .strictObject({ bucket: z.literal('jobs'), path: z.string().min(1).max(1024) })
    .optional(),
});
export type ImportReference = z.infer<typeof importReferenceSchema>;

export type ReferenceImportPayload = { sourceFileIds: [string]; reference: ImportReference };

export type StartReferenceConversion =
  | { ok: true; tenantId: string; sourceFileId: string; payload: ReferenceImportPayload }
  | {
      ok: false;
      code: 'reference_not_found' | 'reference_not_ready' | 'invalid_input' | 'too_large';
    };

/** Writes a selection's bytes to the jobs bucket (the route passes the secret-key write). */
export type StoreSelection = (path: string, bytes: Uint8Array) => Promise<void>;

export async function startReferenceConversion(
  client: SupabaseClient<Database>,
  projectId: string,
  referenceDrawingId: string,
  body: ReferenceConvertBody,
  storeSelection?: StoreSelection,
  newId: () => string = () => crypto.randomUUID(),
): Promise<StartReferenceConversion> {
  const { data, error } = await client
    .from('reference_drawing')
    .select('id, tenant_id, project_id, source_file_id, status, layer_state, manifest_path')
    .eq('id', referenceDrawingId)
    .eq('project_id', projectId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return { ok: false, code: 'reference_not_found' };
  if (data.status !== 'ready') return { ok: false, code: 'reference_not_ready' };
  const names = new Set(
    (Array.isArray(data.layer_state) ? data.layer_state : []).flatMap((l) =>
      l && typeof l === 'object' && !Array.isArray(l) && typeof l.name === 'string' ? [l.name] : [],
    ),
  );
  const named = [...body.layers.map((l) => l.name), ...body.picks.map((p) => p.layer)];
  if (named.some((n) => !names.has(n))) return { ok: false, code: 'invalid_input' };
  // A layer converted whole is not also picked from.
  const whole = new Set(body.layers.map((l) => l.name));
  if (body.picks.some((p) => whole.has(p.layer))) return { ok: false, code: 'invalid_input' };
  const payload: ReferenceImportPayload = {
    sourceFileIds: [data.source_file_id],
    reference: {
      sourceFileId: data.source_file_id,
      referenceDrawingId: data.id,
      layers: body.layers,
      picks: body.picks,
    },
  };
  const tooBig = () => Buffer.byteLength(JSON.stringify(payload), 'utf8') > MAX_PAYLOAD_BYTES;
  if (tooBig() && body.picks.length > 0 && storeSelection && data.manifest_path) {
    const bytes = new TextEncoder().encode(JSON.stringify(body.picks));
    if (bytes.length > SELECTION_MAX_BYTES) return { ok: false, code: 'too_large' };
    // Beside the reference's files: the manifest's folder (inside the version's own company and project).
    const dir = data.manifest_path.slice(0, data.manifest_path.lastIndexOf('/'));
    const path = `${dir}/selections/${newId()}.json`;
    await storeSelection(path, bytes);
    payload.reference = { ...payload.reference, picks: [], selection: { bucket: 'jobs', path } };
  }
  if (tooBig()) return { ok: false, code: 'too_large' };
  return { ok: true, tenantId: data.tenant_id, sourceFileId: data.source_file_id, payload };
}

// ---------- in the import job ----------

/** EZD-903's stored alignment; null leaves the file's inches as plan inches. */
export type ReferencePlacementTransform = {
  offset_x: number;
  offset_y: number;
  rotation_deg: number;
} | null;

function placer(t: ReferencePlacementTransform): { pt: (p: Pt) => Pt; deg: number } {
  if (!t) return { pt: (p) => ({ x: p.x, y: p.y }), deg: 0 };
  const r = (t.rotation_deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return {
    pt: (p) => ({ x: c * p.x - s * p.y + t.offset_x, y: s * p.x + c * p.y + t.offset_y }),
    deg: t.rotation_deg,
  };
}

function inRanges(ranges: ReadonlyArray<readonly [number, number]>, i: number): boolean {
  return ranges.some(([a, b]) => i >= a && i <= b);
}

/**
 * The detector's drawing and layer map for a conversion: model-space entities (space 0) of the chosen layers and
 * the picked records, placed on the plan. Pure.
 */
export function referenceSelection(
  entities: readonly ReferenceEntity[],
  choice: { layers: readonly DxfLayerChoice[]; picks: readonly ReferencePick[] },
  alignment: ReferencePlacementTransform,
): { drawing: DxfDrawing; layerMap: LayerMap } {
  const roles = new Map<string, DxfLayerRole>();
  for (const l of choice.layers) roles.set(l.name, l.role);
  for (const p of choice.picks) roles.set(p.layer, p.role);
  const picks = new Map(choice.picks.map((p) => [p.layer, p.ranges]));
  const whole = new Set(choice.layers.map((l) => l.name));
  const { pt, deg } = placer(alignment);
  const drawing: DxfDrawing = { layers: [], lines: [], arcs: [], polylines: [], skipped: {} };
  for (const e of entities) {
    if (e.space !== 0) continue;
    const ranges = picks.get(e.layer);
    if (!whole.has(e.layer) && !(ranges && inRanges(ranges, e.index))) continue;
    if (e.type === 'LINE' && e.points.length >= 2) {
      drawing.lines.push({ layer: e.layer, a: pt(e.points[0]), b: pt(e.points[1]) });
    } else if (e.type === 'ARC' && e.points.length >= 1 && e.shape.length >= 4) {
      // shape: [mirror, radius (inches), start, end (radians, as the parser reads them)].
      drawing.arcs.push({
        layer: e.layer,
        center: pt(e.points[0]),
        radius: e.shape[1],
        startDeg: (e.shape[2] * 180) / Math.PI + deg,
        endDeg: (e.shape[3] * 180) / Math.PI + deg,
      });
    } else if ((e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') && e.points.length >= 2) {
      drawing.polylines.push({
        layer: e.layer,
        points: e.points.map(pt),
        closed: e.shape[1] === 1,
      });
    } else {
      drawing.skipped[e.type] = (drawing.skipped[e.type] ?? 0) + 1;
    }
  }
  drawing.layers = [...roles.keys()].sort();
  const layerMap: LayerMap = { walls: [], doors: [], windows: [], rooms: [] };
  for (const [name, r] of roles) layerMap[r].push(name);
  return { drawing, layerMap };
}

/**
 * The picks of a conversion: the payload's, or the stored selection's, read back only from inside the job's own
 * company and project folder. Null when the stored selection is missing, outside that folder or unreadable.
 */
export async function readJobSelection(
  db: SupabaseClient<Database>,
  scope: { tenantId: string; projectId: string },
  ref: ImportReference,
): Promise<ReferencePick[] | null> {
  if (ref.selection === undefined) return ref.picks;
  const { path } = ref.selection;
  if (!path.startsWith(`${scope.tenantId}/${scope.projectId}/`) || path.split('/').includes('..')) {
    return null;
  }
  const bytes = await readObject(db, { bucket: 'jobs', path });
  if (!bytes) return null;
  try {
    const parsed = referencePicksSchema.safeParse(JSON.parse(new TextDecoder().decode(bytes)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Reads the stored DXF and detects the chosen part of it (import job). Throws ReferenceReadError on a bad file. */
export async function detectReference(
  bytes: Uint8Array,
  choice: { layers: readonly DxfLayerChoice[]; picks: readonly ReferencePick[] },
  alignment: ReferencePlacementTransform,
): Promise<Detection> {
  const { entities } = await readReferenceEntities(bytes);
  const { drawing, layerMap } = referenceSelection(entities, choice, alignment);
  return detectPolycamDxf(drawing, { layerMap });
}

/** The reference version's alignment, read with the job's secret key and scoped to the job's tenant and project. */
export async function readJobReferenceAlignment(
  db: SupabaseClient<Database>,
  scope: { tenantId: string; projectId: string },
  ref: { referenceDrawingId: string; sourceFileId: string },
): Promise<{ found: boolean; alignment: ReferencePlacementTransform }> {
  const { data, error } = await db
    .from('reference_drawing')
    .select('alignment')
    .eq('id', ref.referenceDrawingId)
    .eq('source_file_id', ref.sourceFileId)
    .eq('tenant_id', scope.tenantId)
    .eq('project_id', scope.projectId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return { found: false, alignment: null };
  const a = data.alignment as {
    offset_x?: unknown;
    offset_y?: unknown;
    rotation_deg?: unknown;
  } | null;
  if (
    !a ||
    typeof a.offset_x !== 'number' ||
    typeof a.offset_y !== 'number' ||
    typeof a.rotation_deg !== 'number'
  ) {
    return { found: true, alignment: null };
  }
  return {
    found: true,
    alignment: { offset_x: a.offset_x, offset_y: a.offset_y, rotation_deg: a.rotation_deg },
  };
}
