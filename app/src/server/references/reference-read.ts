// EZD-901b (S11 Data shown; 11 rules 5, 11; docs/architecture.md Architect references (EZD-901a) "the jobs bucket
// has no member policy, so EZD-901b serves the objects through a server route"): what the editor reads to draw a
// project's reference drawing.
// - listProjectReferences: the project's reference_drawing rows (member client, RLS) and the reference_convert jobs
//   still queued or running (job_select, the same project scope), so the editor can watch a conversion.
// - referenceFiles: one ready reference's manifest and a 900 s signed link per model-space layer file. The row is
//   read with the member's client first (RLS decides who may see it); only then the secret-key client reads the
//   manifest and signs files the manifest names, inside the manifest's own folder.
// - EZD-905 (S11 "Paper-space layout selector"; vault/build/assumptions/EZD-905.md Settled "Where the selector is"):
//   the files of one space, model space (0) by default or one paper-space layout, with the list the selector shows
//   (Model, then each layout in tab order). For a layout, a layer's own sheet file and its view file (model space
//   seen through the layout's viewports) are both signed.
// - EZD-904 (S11 Data shown "reference_drawing: file name ... layer state (... converted)"; board S11 status bar
//   "File", "Converted" badge): the files also carry the uploaded file's name and, per layer, whether its layer_state
//   entry is converted. Read only; nothing here writes.
// - EZD-903 (S11 Decisions 2; S11 "Aligned readout"): the files also carry the reference's alignment (null: not
//   aligned) and the floor it draws on (null: any floor); set_reference_alignment (reference-align.ts) writes them.
// - EZD-908 (S11 Decisions 1 "Keep Arch rev B ... leaves Arch rev B current"): a reference may have versions; each list
//   row carries its reference, version and whether it is the current one, and current versions come first, so the
//   plan draws the current version, never a newer one still waiting for Keep or Accept. The rows also carry the
//   letter, the From name, the decision and the received time, for the Files tab's versions.
// - EZD-922a (S11 States "Unreadable file: error message with Upload again"; R26 R16 "N entities of type X not drawn";
//   vault/build/assumptions/EZD-922a.md Settled "Empty and error", "Not drawn readout"): each list row also carries the
//   uploaded file's name (source_file.original_name, for "Couldn't read {name}.") and its stored not-read counts by
//   entity type (reference_drawing.not_read, EZD-901a), for the status bar's Not drawn readout.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../db/database.types';
import { readObject, SIGNED_DOWNLOAD_SECONDS } from '../storage/objects';

type Db = SupabaseClient<Database>;

export type ReferenceLayerRow = { name: string; color: string; visible: boolean; count: number };
export type ReferenceRow = {
  id: string;
  status: 'ready' | 'failed';
  error: string | null;
  units: string | null;
  layers: ReferenceLayerRow[];
  createdAt: string;
  // EZD-908: the reference (its first version's id), this row's version and whether it is the current one.
  referenceId: string;
  versionNo: number;
  isCurrent: boolean;
  revLabel: string | null;
  sourceName: string | null;
  decision: 'kept' | 'accepted' | null;
  receivedAt: string | null;
  // EZD-922a: the uploaded file's name (null when unknown) and the entities not drawn, by DXF type.
  fileName: string | null;
  notRead: Record<string, number>;
};
export type ReferenceList = { references: ReferenceRow[]; converting: Array<{ jobId: string }> };

export type ReferenceFileLayer = ReferenceLayerRow & {
  // EZD-904: the layer's layer_state entry says it was converted (EZD-906 sets it).
  converted?: boolean;
  file: string | null;
  url: string | null;
  // EZD-905: the layer's model space seen through the layout's viewports (null for model space or none).
  viewFile: string | null;
  viewUrl: string | null;
};
// EZD-905: one choice of the layout selector: Model (space 0), then each layout in tab order with its count.
export type ReferenceSpaceChoice = { space: number; name: string; count: number };
export type ReferenceFiles = {
  id: string;
  units: { name: string; inchesPerUnit: number };
  // The space these files draw, and the choices.
  space: number;
  spaces: ReferenceSpaceChoice[];
  origin: { x: number; y: number };
  // EZD-904: the uploaded file's name (source_file.original_name).
  fileName?: string;
  // EZD-921: the architect's revision letter (reference_drawing.rev_label; null when none was typed) and when the
  // file was received (source_file.uploaded_at), for the Files tab row.
  revLabel?: string | null;
  receivedAt?: string | null;
  // EZD-903: reference_drawing.alignment and floor_id as stored.
  alignment?: unknown;
  floorId?: string | null;
  layers: ReferenceFileLayer[];
};

export class ReferenceReadFailure extends Error {
  constructor(readonly code: 'reference_not_found' | 'storage_unavailable') {
    super(code);
    this.name = 'ReferenceReadFailure';
  }
}

const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

function layerRows(v: unknown): ReferenceLayerRow[] {
  if (!Array.isArray(v)) return [];
  return v.map((l: Record<string, unknown>) => ({
    name: str(l?.name),
    color: str(l?.color, '#ffffff'),
    visible: l?.visible !== false,
    count: num(l?.count),
  }));
}

const originalName = (source: unknown): string | null => {
  const name = (source as { original_name?: unknown } | null)?.original_name;
  return typeof name === 'string' && name !== '' ? name : null;
};

/** EZD-922a: reference_drawing.not_read as stored (type -> count); anything not a positive whole count is left out. */
export function notReadCounts(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [type, n] of Object.entries(v as Record<string, unknown>)) {
    if (typeof n === 'number' && Number.isInteger(n) && n > 0) out[type] = n;
  }
  return out;
}

const uploadedAt = (source: unknown): string | null => {
  const at = (source as { uploaded_at?: unknown } | null)?.uploaded_at;
  return typeof at === 'string' ? at : null;
};

export async function listProjectReferences(db: Db, projectId: string): Promise<ReferenceList> {
  const [rows, jobs] = await Promise.all([
    db
      .from('reference_drawing')
      .select(
        'id, status, error, units, layer_state, created_at, reference_id, version_no, is_current, rev_label, source_name, decision, not_read, source_file(uploaded_at, original_name)',
      )
      .eq('project_id', projectId)
      .order('is_current', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .limit(50),
    db
      .from('job')
      .select('id')
      .eq('project_id', projectId)
      .eq('kind', 'reference_convert')
      .in('status', ['queued', 'running'])
      .order('created_at', { ascending: true })
      .limit(50),
  ]);
  if (rows.error) throw rows.error;
  if (jobs.error) throw jobs.error;
  return {
    references: rows.data.map((r) => ({
      id: r.id,
      status: r.status as 'ready' | 'failed',
      error: r.error,
      units: r.units,
      layers: layerRows(r.layer_state),
      createdAt: r.created_at,
      referenceId: r.reference_id ?? r.id,
      versionNo: r.version_no,
      isCurrent: r.is_current,
      revLabel: r.rev_label,
      sourceName: r.source_name,
      decision: (r.decision as 'kept' | 'accepted' | null) ?? null,
      receivedAt: uploadedAt(r.source_file),
      fileName: originalName(r.source_file),
      notRead: notReadCounts(r.not_read),
    })),
    converting: jobs.data.map((j) => ({ jobId: j.id })),
  };
}

// A manifest file name as the job writes it (layer-<n>-<space>.bin); anything else is never signed.
const FILE_NAME = /^layer-\d{1,6}-\d{1,4}(-view)?\.bin$/;
const MANIFEST_FILE = '/manifest.json';

type ManifestLayer = {
  name?: unknown;
  color?: unknown;
  visible?: unknown;
  entityCount?: unknown;
  bySpace?: unknown;
  files?: unknown;
};

// EZD-905: the selector's choices from a manifest: Model (its count is the model-space entities of every layer),
// then each layout in tab order. A manifest written before EZD-905 has no layouts.
export function spaceChoices(manifest: {
  layers?: ManifestLayer[];
  layouts?: Array<{ space?: unknown; name?: unknown; count?: unknown }>;
}): ReferenceSpaceChoice[] {
  const layers = Array.isArray(manifest.layers) ? manifest.layers : [];
  return [
    {
      space: 0,
      name: 'Model',
      count: layers.reduce((n, l) => n + (Array.isArray(l.bySpace) ? num(l.bySpace[0]) : 0), 0),
    },
    ...(Array.isArray(manifest.layouts) ? manifest.layouts : []).flatMap((l) =>
      typeof l.space === 'number' && Number.isInteger(l.space) && l.space > 0
        ? [{ space: l.space, name: str(l.name), count: num(l.count) }]
        : [],
    ),
  ];
}

export async function referenceFiles(
  memberDb: Db,
  secretDb: Db,
  projectId: string,
  referenceId: string,
  space = 0,
): Promise<ReferenceFiles> {
  if (!Number.isInteger(space) || space < 0) throw new ReferenceReadFailure('reference_not_found');
  const { data: row, error } = await memberDb
    .from('reference_drawing')
    .select(
      'id, tenant_id, project_id, status, manifest_path, layer_state, rev_label, alignment, floor_id, source_file(original_name, uploaded_at)',
    )
    .eq('id', referenceId)
    .eq('project_id', projectId)
    .maybeSingle();
  if (error) throw error;
  if (!row || row.status !== 'ready' || !row.manifest_path)
    throw new ReferenceReadFailure('reference_not_found');
  const manifestPath = row.manifest_path;
  const prefix = `${row.tenant_id}/${row.project_id}/`;
  if (
    !manifestPath.startsWith(prefix) ||
    !manifestPath.endsWith(MANIFEST_FILE) ||
    manifestPath.includes('..')
  ) {
    throw new ReferenceReadFailure('reference_not_found');
  }
  const dir = manifestPath.slice(0, -MANIFEST_FILE.length);
  const bytes = await readObject(secretDb, { bucket: 'jobs', path: manifestPath });
  if (!bytes) throw new ReferenceReadFailure('reference_not_found');
  let manifest: {
    units?: { name?: unknown; inchesPerUnit?: unknown };
    spaces?: Array<{ origin?: { x?: unknown; y?: unknown } }>;
    layouts?: Array<{ space?: unknown; name?: unknown; count?: unknown }>;
    layers?: ManifestLayer[];
  };
  try {
    manifest = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new ReferenceReadFailure('storage_unavailable');
  }
  const manifestLayers = Array.isArray(manifest.layers) ? manifest.layers : [];
  const spaces = spaceChoices(manifest);
  if (!spaces.some((c) => c.space === space)) throw new ReferenceReadFailure('reference_not_found');
  const layers = manifestLayers.map((l) => {
    const files = Array.isArray(l.files)
      ? (l.files as Array<{ space?: unknown; file?: unknown; view?: unknown }>)
      : [];
    const pick = (view: boolean) =>
      files.find(
        (f) =>
          f.space === space &&
          (f.view === true) === view &&
          typeof f.file === 'string' &&
          FILE_NAME.test(f.file),
      );
    const own = pick(false);
    const view = space === 0 ? undefined : pick(true);
    return {
      name: str(l.name),
      color: str(l.color, '#ffffff'),
      visible: l.visible !== false,
      count: num(l.entityCount),
      file: own ? (own.file as string) : null,
      viewFile: view ? (view.file as string) : null,
    };
  });
  const paths = layers.flatMap((l) =>
    [l.file, l.viewFile].flatMap((f) => (f ? [`${dir}/${f}`] : [])),
  );
  const urls = new Map<string, string>();
  if (paths.length > 0) {
    const signed = await secretDb.storage
      .from('jobs')
      .createSignedUrls(paths, SIGNED_DOWNLOAD_SECONDS);
    if (signed.error) throw new ReferenceReadFailure('storage_unavailable');
    for (const s of signed.data) {
      if (s.path && s.signedUrl && !s.error) urls.set(s.path, s.signedUrl);
    }
  }
  const origin = manifest.spaces?.[space]?.origin;
  const converted = new Set(
    (Array.isArray(row.layer_state)
      ? (row.layer_state as Array<Record<string, unknown>>)
      : []
    ).flatMap((l) => (l?.converted === true && typeof l.name === 'string' ? [l.name] : [])),
  );
  const source = row.source_file as { original_name?: unknown; uploaded_at?: unknown } | null;
  return {
    id: row.id,
    units: {
      name: str(manifest.units?.name, 'unitless'),
      inchesPerUnit: num(manifest.units?.inchesPerUnit) || 1,
    },
    space,
    spaces,
    origin: { x: num(origin?.x), y: num(origin?.y) },
    fileName: str(source?.original_name),
    revLabel: row.rev_label ?? null,
    receivedAt: typeof source?.uploaded_at === 'string' ? source.uploaded_at : null,
    alignment: row.alignment ?? null,
    floorId: row.floor_id ?? null,
    layers: layers.map((l) => ({
      name: l.name,
      color: l.color,
      visible: l.visible,
      count: l.count,
      converted: converted.has(l.name),
      file: l.file,
      url: l.file ? (urls.get(`${dir}/${l.file}`) ?? null) : null,
      viewFile: l.viewFile,
      viewUrl: l.viewFile ? (urls.get(`${dir}/${l.viewFile}`) ?? null) : null,
    })),
  };
}
