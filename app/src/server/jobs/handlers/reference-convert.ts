// EZD-901a (phase-09 EZD-901a "The DXF parser ... runs once per upload in a background job: entities are converted
// per layer into binary geometry buffers ... plus a per-layer snap index, stored in Storage beside the original; the
// browser never parses DXF text. Entity types the parser cannot read are counted per type and stored with the
// reference"; 03c reference_drawing; S11 States Error "Unreadable file"): the reference_convert job. The payload names
// one uploaded DXF drawing (source_file kind dxf) of the job's project. The job reads it from the sources bucket,
// converts it (reference-dxf/convert.ts), writes each layer buffer and manifest.json under the job's output folder in
// the jobs bucket (<tenant>/<project>/<job>/out/reference/; docs/architecture.md Background jobs "Output paths are
// fixed by job id"; vault/build/assumptions.md EZD-901a "beside the original") and upserts the file's
// reference_drawing row: ready with the layer state, units and not-read counts, or failed with a stable code.
// Runs with the secret key, so every query is filtered by the job's tenant and project. Safe to run twice: the
// objects are written with upsert at fixed paths and the row is keyed by source_file_id.
// EZD-921 (R31; S11 Decisions 9): the payload may carry the architect's revision letter typed at upload; it is stored
// as rev_label. A payload without one never clears a letter already stored.
// EZD-908 (S11 Upload new version; vault/build/assumptions/EZD-908.md Settled): a payload with versionOf (any version
// of a reference of the job's project) writes the file as that reference's next version through
// public.save_reference_version (numbered, not current, alignment and layer state carried over, review item and
// event in one transaction), with the optional From name (sourceName).
// EZD-909a (phase-09 EZD-909a "in the upload background job, build the diff between the new version and the current
// one"; vault/build/assumptions/EZD-909a.md Settled "When it runs"): a ready new version is then compared with the
// reference's current version in this same job (reference-diff/build.ts), stored as the pair (current, new). A diff
// that cannot be built is stored failed and never fails the conversion; the pair can be queued again on request.
import { z } from 'zod';
import type { Json as DbJson } from '../../db/database.types';
import { readObject } from '../../storage/objects';
import { readJobSourceFiles } from '../../storage/source-files';
import { createJobsDbClient } from '../db';
import { ARCH_REV_PATTERN, SOURCE_NAME_MAX } from '../../../lib/reference/arch-rev';
import { JobError } from '../errors';
import { DxfEntityLimitError } from '../../../lib/defaults/dxf-limits';
import { readTenantDxfLimits } from '../../defaults/defaults';
import type { JobHandler } from '../registry';
import { convertReferenceDxf, type ReferenceManifest, ReferenceReadError } from '../reference-dxf/convert';
import { saveReferenceVersion } from '../../references/reference-versions';
import { buildReferenceDiff, markReferenceDiffFailed } from '../reference-diff/build';

// Column values that are never SQL null.
type Json = NonNullable<DbJson>;

export type ReferenceConvertPayload = {
  sourceFileId: string;
  revLabel?: string;
  // EZD-908: the reference this file is a new version of, and who it is from.
  versionOf?: string;
  sourceName?: string;
};

// EZD-1702 (AC-EZD-1702-1; vault/build/assumptions/EZD-1702.md Settled "Where the limits apply"): a drawing with more
// entities than the company's Defaults allow is refused: nothing is written (no reference, no version, no layer
// files) and the job ends with the count and the limit, which the upload's message names.
export type ReferenceConvertRefused = { refused: 'too_many_entities'; entities: number; limit: number };
export type ReferenceConvertResult =
  | { referenceDrawingId: string; status: 'ready' | 'failed' }
  | ReferenceConvertRefused;

export const REFERENCE_MANIFEST_FILE = 'manifest.json';

// The job's output folder for the reference (jobs bucket).
export function referenceOutputDir(job: { tenant_id: string; project_id: string; id: string }): string {
  return `${job.tenant_id}/${job.project_id}/${job.id}/out/reference`;
}

// The S11 layer rows (03c layer_state): name, file colour, visible, count, converted.
export function layerState(manifest: ReferenceManifest) {
  return manifest.layers.map((l) => ({
    name: l.name,
    color: l.color,
    visible: l.visible,
    count: l.entityCount,
    converted: false,
  }));
}

export const referenceConvertHandler: JobHandler<
  ReferenceConvertPayload,
  never,
  ReferenceConvertResult
> = {
  kind: 'reference_convert',
  payload: z.object({
    sourceFileId: z.uuid(),
    revLabel: z.string().regex(ARCH_REV_PATTERN).optional(),
    versionOf: z.uuid().optional(),
    sourceName: z.string().trim().min(1).max(SOURCE_NAME_MAX).optional(),
  }),
  result: z.union([
    z.object({
      referenceDrawingId: z.uuid(),
      status: z.enum(['ready', 'failed']),
    }),
    z.object({
      refused: z.literal('too_many_entities'),
      entities: z.number().int().positive(),
      limit: z.number().int().positive(),
    }),
  ]),
  maxAttempts: 3,
  async run(ctx) {
    const projectId = ctx.job.project_id;
    if (!projectId) throw new JobError('invalid_payload', { retry: false });
    const tenantId = ctx.job.tenant_id;
    const db = createJobsDbClient();

    const [file] = await readJobSourceFiles(db, { tenantId, projectId }, [ctx.payload.sourceFileId]);
    if (!file || !file.uploaded || file.kind !== 'dxf') {
      throw new JobError('source_file_not_found', { retry: false });
    }

    type Row = {
      status: 'ready' | 'failed';
      error: string | null;
      units: string | null;
      layer_state: Json;
      not_read: Json;
      manifest_path: string | null;
    };
    let row: Row = failed('unreadable_dxf');
    const bytes = await readObject(db, { bucket: 'sources', path: file.storagePath });
    if (!bytes) {
      row = failed('source_missing');
    } else {
      let converted: Awaited<ReturnType<typeof convertReferenceDxf>> | null = null;
      const limits = await readTenantDxfLimits(db, tenantId);
      try {
        converted = await convertReferenceDxf(bytes, { maxEntities: limits.maxEntities });
      } catch (e) {
        if (e instanceof DxfEntityLimitError) {
          return { done: { refused: 'too_many_entities', entities: e.entities, limit: e.limit } };
        }
        if (!(e instanceof ReferenceReadError)) throw e;
        row = failed(e.code);
      }
      if (converted) {
        const dir = referenceOutputDir({ tenant_id: tenantId, project_id: projectId, id: ctx.job.id });
        const storage = db.storage.from('jobs');
        for (const [name, data] of converted.files) {
          const { error } = await storage.upload(`${dir}/${name}`, data, {
            contentType: 'application/octet-stream',
            upsert: true,
          });
          if (error) throw new JobError('storage_unavailable', { retry: true });
        }
        const manifestPath = `${dir}/${REFERENCE_MANIFEST_FILE}`;
        const { error } = await storage.upload(manifestPath, JSON.stringify(converted.manifest), {
          contentType: 'application/json',
          upsert: true,
        });
        if (error) throw new JobError('storage_unavailable', { retry: true });
        row = {
          status: 'ready',
          error: null,
          units: converted.manifest.units.name,
          layer_state: layerState(converted.manifest) as Json,
          not_read: converted.manifest.notRead as Json,
          manifest_path: manifestPath,
        };
      }
    }

    if (ctx.payload.versionOf !== undefined) {
      const id = await saveReferenceVersion(db, {
        jobId: ctx.job.id,
        tenantId,
        projectId,
        sourceFileId: file.id,
        versionOf: ctx.payload.versionOf,
        revLabel: ctx.payload.revLabel ?? null,
        sourceName: ctx.payload.sourceName ?? null,
        row,
      }).catch((e: unknown) => {
        if (isNotFound(e)) throw new JobError('reference_not_found', { retry: false });
        throw e;
      });
      if (row.status === 'ready') await diffWithCurrent(db, { tenantId, projectId, newVersionId: id });
      return { done: { referenceDrawingId: id, status: row.status } };
    }

    const { data: saved, error } = await db
      .from('reference_drawing')
      .upsert(
        {
          tenant_id: tenantId,
          project_id: projectId,
          source_file_id: file.id,
          job_id: ctx.job.id,
          ...row,
          ...(ctx.payload.revLabel !== undefined ? { rev_label: ctx.payload.revLabel } : {}),
        },
        { onConflict: 'source_file_id' },
      )
      .select('id, status')
      .single();
    if (error) throw error;
    return { done: { referenceDrawingId: saved.id, status: saved.status as 'ready' | 'failed' } };
  },
};

// EZD-909a: the new version against the reference's current one. Never throws: a failure is stored on the pair.
async function diffWithCurrent(
  db: ReturnType<typeof createJobsDbClient>,
  o: { tenantId: string; projectId: string; newVersionId: string },
): Promise<void> {
  const { data: version } = await db
    .from('reference_drawing')
    .select('reference_id')
    .eq('id', o.newVersionId)
    .eq('tenant_id', o.tenantId)
    .maybeSingle();
  if (!version?.reference_id) return;
  const { data: current } = await db
    .from('reference_drawing')
    .select('id')
    .eq('reference_id', version.reference_id)
    .eq('tenant_id', o.tenantId)
    .eq('project_id', o.projectId)
    .eq('is_current', true)
    .maybeSingle();
  if (!current || current.id === o.newVersionId) return;
  const pair = { tenantId: o.tenantId, projectId: o.projectId, fromVersionId: current.id, toVersionId: o.newVersionId };
  try {
    await buildReferenceDiff(db, pair);
  } catch (e) {
    await markReferenceDiffFailed(db, pair, e instanceof JobError ? e.code : 'diff_failed').catch(() => undefined);
  }
}

// public.save_reference_version's "not this job's reference" (P0002).
function isNotFound(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { code?: unknown }).code === 'P0002';
}

function failed(code: string): {
  status: 'failed';
  error: string;
  units: null;
  layer_state: Json;
  not_read: Json;
  manifest_path: null;
} {
  return {
    status: 'failed' as const,
    error: code,
    units: null,
    layer_state: [] as Json,
    not_read: {} as Json,
    manifest_path: null,
  };
}
