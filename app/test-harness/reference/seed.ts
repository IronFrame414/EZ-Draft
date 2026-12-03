// EZD-901b: a ready reference for a test project, as the reference_convert job (EZD-901a) leaves it: the fixture
// architect DXF converted by the job's own conversion, its layer files and manifest in the jobs bucket under a job's
// output folder, and the reference_drawing row (ready). Written with the secret-key client, as the job writes. The
// source_file row stands for the upload (its bytes are not needed to draw). Test-only; usable from vitest and
// Playwright (no server-only imports).
// EZD-909a: `uploadSource` also stores the fixture bytes in the sources bucket at the source file's path (the diff job
// re-reads the DXF), and `versionOf` seeds the file as a later, not current, version of that reference (`versionNo`,
// default 2), as the reference_convert job's save_reference_version leaves it.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { convertReferenceDxf } from '../../src/server/jobs/reference-dxf/convert';

function repoRoot(): string {
  let dir = process.cwd();
  for (;;) {
    try {
      readFileSync(path.join(dir, 'pnpm-workspace.yaml'));
      return dir;
    } catch {
      const up = path.dirname(dir);
      if (up === dir) throw new Error('no pnpm-workspace.yaml above ' + process.cwd());
      dir = up;
    }
  }
}

export const REFERENCE_FIXTURE = 'fixtures/synthetic/architect-plan.dxf';

export type SeededReference = {
  referenceId: string;
  sourceFileId: string;
  dir: string;
  files: string[];
  // EZD-909a: source objects to remove (sources bucket).
  sources: string[];
};

export async function seedReadyReference(
  admin: SupabaseClient,
  o: {
    tenantId: string;
    projectId: string;
    fixture?: string;
    uploadSource?: boolean;
    versionOf?: string;
    versionNo?: number;
    revLabel?: string;
  },
): Promise<SeededReference> {
  const bytes = new Uint8Array(readFileSync(path.join(repoRoot(), o.fixture ?? REFERENCE_FIXTURE)));
  const converted = await convertReferenceDxf(bytes);
  const sourceFileId = randomUUID();
  const sf = await admin.from('source_file').insert({
    id: sourceFileId,
    tenant_id: o.tenantId,
    project_id: o.projectId,
    kind: 'dxf',
    storage_path: `${o.tenantId}/${o.projectId}/${sourceFileId}`,
    original_name: path.basename(o.fixture ?? REFERENCE_FIXTURE),
    content_type: 'image/vnd.dxf',
    size_bytes: bytes.length,
    uploaded_at: new Date().toISOString(),
  });
  if (sf.error) throw sf.error;
  const sources: string[] = [];
  if (o.uploadSource) {
    const sourcePath = `${o.tenantId}/${o.projectId}/${sourceFileId}`;
    const su = await admin.storage
      .from('sources')
      .upload(sourcePath, bytes, { contentType: 'image/vnd.dxf', upsert: true });
    if (su.error) throw su.error;
    sources.push(sourcePath);
  }
  const dir = `${o.tenantId}/${o.projectId}/${randomUUID()}/out/reference`;
  const files: string[] = [];
  for (const [name, data] of converted.files) {
    const up = await admin.storage
      .from('jobs')
      .upload(`${dir}/${name}`, data, { contentType: 'application/octet-stream', upsert: true });
    if (up.error) throw up.error;
    files.push(`${dir}/${name}`);
  }
  const manifestPath = `${dir}/manifest.json`;
  const mu = await admin.storage
    .from('jobs')
    .upload(manifestPath, JSON.stringify(converted.manifest), {
      contentType: 'application/json',
      upsert: true,
    });
  if (mu.error) throw mu.error;
  files.push(manifestPath);
  const { data, error } = await admin
    .from('reference_drawing')
    .insert({
      tenant_id: o.tenantId,
      project_id: o.projectId,
      source_file_id: sourceFileId,
      status: 'ready',
      units: converted.manifest.units.name,
      layer_state: converted.manifest.layers.map((l) => ({
        name: l.name,
        color: l.color,
        visible: l.visible,
        count: l.entityCount,
        converted: false,
      })),
      not_read: converted.manifest.notRead,
      manifest_path: manifestPath,
      ...(o.versionOf !== undefined
        ? { reference_id: o.versionOf, version_no: o.versionNo ?? 2, is_current: false }
        : {}),
      ...(o.revLabel !== undefined ? { rev_label: o.revLabel } : {}),
    })
    .select('id')
    .single();
  if (error) throw error;
  return { referenceId: (data as { id: string }).id, sourceFileId, dir, files, sources };
}

/** Removes the seeded files (rows go with the project's cleanup). */
export async function removeSeededReference(
  admin: SupabaseClient,
  seeded: SeededReference,
): Promise<void> {
  if (seeded.files.length > 0) await admin.storage.from('jobs').remove(seeded.files);
  if (seeded.sources.length > 0) await admin.storage.from('sources').remove(seeded.sources);
}
