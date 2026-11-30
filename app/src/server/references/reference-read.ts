// EZD-901b (S11 Data shown; 11 rules 5, 11; docs/architecture.md Architect references (EZD-901a) "the jobs bucket
// has no member policy, so EZD-901b serves the objects through a server route"): what the editor reads to draw a
// project's reference drawing.
// - listProjectReferences: the project's reference_drawing rows (member client, RLS) and the reference_convert jobs
//   still queued or running (job_select, the same project scope), so the editor can watch a conversion.
// - referenceFiles: one ready reference's manifest and a 900 s signed link per model-space layer file. The row is
//   read with the member's client first (RLS decides who may see it); only then the secret-key client reads the
//   manifest and signs files the manifest names, inside the manifest's own folder.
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
};
export type ReferenceList = { references: ReferenceRow[]; converting: Array<{ jobId: string }> };

export type ReferenceFileLayer = ReferenceLayerRow & { file: string | null; url: string | null };
export type ReferenceFiles = {
  id: string;
  units: { name: string; inchesPerUnit: number };
  origin: { x: number; y: number };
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

export async function listProjectReferences(db: Db, projectId: string): Promise<ReferenceList> {
  const [rows, jobs] = await Promise.all([
    db
      .from('reference_drawing')
      .select('id, status, error, units, layer_state, created_at')
      .eq('project_id', projectId)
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
    })),
    converting: jobs.data.map((j) => ({ jobId: j.id })),
  };
}

// A manifest file name as the job writes it (layer-<n>-<space>.bin); anything else is never signed.
const FILE_NAME = /^layer-\d{1,6}-\d{1,4}\.bin$/;
const MANIFEST_FILE = '/manifest.json';

type ManifestLayer = {
  name?: unknown;
  color?: unknown;
  visible?: unknown;
  entityCount?: unknown;
  files?: unknown;
};

export async function referenceFiles(
  memberDb: Db,
  secretDb: Db,
  projectId: string,
  referenceId: string,
): Promise<ReferenceFiles> {
  const { data: row, error } = await memberDb
    .from('reference_drawing')
    .select('id, tenant_id, project_id, status, manifest_path')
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
    layers?: ManifestLayer[];
  };
  try {
    manifest = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new ReferenceReadFailure('storage_unavailable');
  }
  const layers = (Array.isArray(manifest.layers) ? manifest.layers : []).map((l) => {
    const files = Array.isArray(l.files)
      ? (l.files as Array<{ space?: unknown; file?: unknown }>)
      : [];
    const model = files.find(
      (f) => f.space === 0 && typeof f.file === 'string' && FILE_NAME.test(f.file),
    );
    return {
      name: str(l.name),
      color: str(l.color, '#ffffff'),
      visible: l.visible !== false,
      count: num(l.entityCount),
      file: model ? (model.file as string) : null,
    };
  });
  const paths = layers.flatMap((l) => (l.file ? [`${dir}/${l.file}`] : []));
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
  const origin = manifest.spaces?.[0]?.origin;
  return {
    id: row.id,
    units: {
      name: str(manifest.units?.name, 'unitless'),
      inchesPerUnit: num(manifest.units?.inchesPerUnit) || 1,
    },
    origin: { x: num(origin?.x), y: num(origin?.y) },
    layers: layers.map((l) => ({
      ...l,
      url: l.file ? (urls.get(`${dir}/${l.file}`) ?? null) : null,
    })),
  };
}
