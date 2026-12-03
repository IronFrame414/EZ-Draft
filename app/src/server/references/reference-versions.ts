// EZD-908 (S11 Upload new version; S11 Decisions 1, 2; AC-EZD-908-1; vault/build/assumptions/EZD-908.md Settled
// "Versions and the current one", "What a new version copies", "Upload new version"): reference versions on the
// server.
// - carryLayerState / carryConvertStatus: what a new version takes from the current one, by layer name. A layer the
//   current version also has keeps its visibility, colour and converted flag; a new layer starts as the file has it
//   (visible, its file colour). convert_status keeps the entries of layers the new file still has.
// - saveReferenceVersion: the reference_convert job's write of a new version through public.save_reference_version
//   (secret key), which numbers it, copies the alignment and floor, opens the review item and logs the event in one
//   transaction.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '../db/database.types';

type Db = SupabaseClient<Database>;

export type LayerStateEntry = {
  name: string;
  color: string;
  visible: boolean;
  count: number;
  converted: boolean;
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export function carryLayerState(
  previous: unknown,
  next: readonly LayerStateEntry[],
): LayerStateEntry[] {
  const before = new Map<string, Record<string, unknown>>();
  if (Array.isArray(previous)) {
    for (const l of previous) if (isRecord(l) && typeof l.name === 'string') before.set(l.name, l);
  }
  return next.map((l) => {
    const old = before.get(l.name);
    if (!old) return { ...l };
    return {
      ...l,
      visible: typeof old.visible === 'boolean' ? old.visible : l.visible,
      color: typeof old.color === 'string' ? old.color : l.color,
      converted: old.converted === true,
    };
  });
}

export function carryConvertStatus(
  previous: unknown,
  next: readonly { name: string }[],
): Record<string, Json> {
  if (!isRecord(previous)) return {};
  const names = new Set(next.map((l) => l.name));
  const out: Record<string, Json> = {};
  for (const [name, value] of Object.entries(previous)) {
    if (names.has(name)) out[name] = value as Json;
  }
  return out;
}

export type SavedConversion = {
  status: 'ready' | 'failed';
  error: string | null;
  units: string | null;
  layer_state: Json;
  not_read: Json;
  manifest_path: string | null;
};

/** The job's write of a new version (secret-key client). Answers the version row's id. */
export async function saveReferenceVersion(
  secretDb: Db,
  input: {
    jobId: string;
    tenantId: string;
    projectId: string;
    sourceFileId: string;
    versionOf: string;
    revLabel: string | null;
    sourceName: string | null;
    row: SavedConversion;
  },
): Promise<string> {
  // The current version's layer state, to carry over by layer name.
  const { data: of, error: ofError } = await secretDb
    .from('reference_drawing')
    .select('reference_id')
    .eq('id', input.versionOf)
    .eq('tenant_id', input.tenantId)
    .eq('project_id', input.projectId)
    .maybeSingle();
  if (ofError) throw ofError;
  let layerState = input.row.layer_state;
  let convertStatus: Json = {};
  if (of?.reference_id) {
    const { data: current, error } = await secretDb
      .from('reference_drawing')
      .select('layer_state, convert_status')
      .eq('reference_id', of.reference_id)
      .eq('tenant_id', input.tenantId)
      .eq('is_current', true)
      .maybeSingle();
    if (error) throw error;
    if (current && Array.isArray(input.row.layer_state)) {
      const next = input.row.layer_state as unknown as LayerStateEntry[];
      layerState = carryLayerState(current.layer_state, next) as unknown as Json;
      convertStatus = carryConvertStatus(current.convert_status, next);
    }
  }
  // The function's text arguments take null; the generated argument types do not say so.
  const { data, error } = await secretDb.rpc('save_reference_version', {
    p_job: input.jobId,
    p_source_file: input.sourceFileId,
    p_reference: input.versionOf,
    p_rev_label: input.revLabel as string,
    p_source_name: input.sourceName as string,
    p_status: input.row.status,
    p_error: input.row.error as string,
    p_units: input.row.units as string,
    p_layer_state: layerState,
    p_convert_status: convertStatus,
    p_not_read: input.row.not_read,
    p_manifest_path: input.row.manifest_path as string,
  });
  if (error) throw error;
  return data as string;
}
