// EZD-909a (phase-09 EZD-909a; S11 Change summary, Changes list, Decisions 9; vault/build/assumptions/EZD-909a.md
// Settled "The reference_diff table", "Tolerance while Defaults is Not set", "Affected", "When it runs"): builds and
// stores the change list of one pair of versions of a reference. Shared by the diff job (any pair, on request) and the
// reference_convert job (the new version against the current one). Runs with the secret key, so every query is
// filtered by the job's tenant and project.
// - Both versions are re-read from their uploaded DXF (sources bucket) by readReferenceEntities: the layer buffers
//   keep no handles or text values.
// - The tolerance is the effective Defaults `reference_change_tolerance` (the project's copy over the company's); while
//   it is Not set, the fixed 1/64" comparison tolerance (03g).
// - Markups on the reference (target reference, target_id its reference_id) and the plan objects of the project
//   (those on a level; on the reference's floor when it has one) are checked against each change, through the
//   Current (to) version's units and alignment.
// - The row is upserted on (reference_id, from, to): ready with the list, or failed with a stable code.
import type { SupabaseClient } from '@supabase/supabase-js';
import { COMPARISON_TOLERANCE_IN } from '@ezdraft/geometry';
import type { Database, Json } from '../../db/database.types';
import { effectiveDefaults } from '../../../lib/defaults/values';
import { projectCopyOf } from '../../defaults/defaults';
import { readObject } from '../../storage/objects';
import { readJobSourceFiles } from '../../storage/source-files';
import { JobError } from '../errors';
import { readReferenceEntities, ReferenceReadError } from '../reference-dxf/convert';
import { markAffected, markupShapes, objectShapes, type Alignment } from './affected';
import { diffReferenceEntities } from './diff';

type Db = SupabaseClient<Database>;

export type DiffPairInput = {
  tenantId: string;
  projectId: string;
  fromVersionId: string;
  toVersionId: string;
};

export const TOLERANCE_KEY = 'reference_change_tolerance';

// Rows read per page (PostgREST answers at most its max rows per request).
const PAGE = 1000;

/** The tolerance the diff compares with, in inches: Defaults, else the fixed 03g comparison tolerance. */
export async function referenceChangeTolerance(db: Db, tenantId: string, projectId: string): Promise<number> {
  const [tenant, project] = await Promise.all([
    db.from('tenant').select('defaults').eq('id', tenantId).maybeSingle(),
    db.from('project').select('settings').eq('id', projectId).eq('tenant_id', tenantId).maybeSingle(),
  ]);
  if (tenant.error) throw tenant.error;
  if (project.error) throw project.error;
  const stored = tenant.data?.defaults;
  const v = effectiveDefaults(
    typeof stored === 'object' && stored !== null && !Array.isArray(stored) ? (stored as Record<string, unknown>) : {},
    projectCopyOf(project.data?.settings),
  )[TOLERANCE_KEY];
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : COMPARISON_TOLERANCE_IN;
}

async function pairRows(db: Db, input: DiffPairInput) {
  const { data, error } = await db
    .from('reference_drawing')
    .select('id, reference_id, status, source_file_id, alignment, floor_id')
    .eq('tenant_id', input.tenantId)
    .eq('project_id', input.projectId)
    .in('id', [input.fromVersionId, input.toVersionId]);
  if (error) throw error;
  const from = data.find((r) => r.id === input.fromVersionId);
  const to = data.find((r) => r.id === input.toVersionId);
  if (
    !from ||
    !to ||
    input.fromVersionId === input.toVersionId ||
    from.reference_id !== to.reference_id ||
    from.status !== 'ready' ||
    to.status !== 'ready'
  ) {
    throw new JobError('reference_not_found', { retry: false });
  }
  return { from, to, referenceId: from.reference_id as string };
}

async function entitiesOf(db: Db, input: DiffPairInput, sourceFileId: string) {
  const [file] = await readJobSourceFiles(db, { tenantId: input.tenantId, projectId: input.projectId }, [sourceFileId]);
  if (!file || !file.uploaded) throw new JobError('source_missing', { retry: false });
  let bytes: Uint8Array | null;
  try {
    bytes = await readObject(db, { bucket: 'sources', path: file.storagePath });
  } catch {
    throw new JobError('storage_unavailable', { retry: true });
  }
  if (!bytes) throw new JobError('source_missing', { retry: false });
  try {
    return await readReferenceEntities(bytes);
  } catch (e) {
    if (e instanceof ReferenceReadError) throw new JobError(e.code, { retry: false });
    throw e;
  }
}

async function allRows<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const out: T[] = [];
  for (let at = 0; ; at += PAGE) {
    const { data, error } = await page(at, at + PAGE - 1);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
}

const isAlignment = (v: unknown): v is NonNullable<Alignment> =>
  typeof v === 'object' &&
  v !== null &&
  typeof (v as { offset_x?: unknown }).offset_x === 'number' &&
  typeof (v as { offset_y?: unknown }).offset_y === 'number' &&
  typeof (v as { rotation_deg?: unknown }).rotation_deg === 'number';

/** Builds the pair's change list and stores it ready. Throws JobError on a pair or file that cannot be compared. */
export async function buildReferenceDiff(db: Db, input: DiffPairInput): Promise<{ diffId: string }> {
  const { from, to, referenceId } = await pairRows(db, input);
  const [before, after, tolerance] = await Promise.all([
    entitiesOf(db, input, from.source_file_id),
    entitiesOf(db, input, to.source_file_id),
    referenceChangeTolerance(db, input.tenantId, input.projectId),
  ]);
  const { changes } = diffReferenceEntities(before.entities, after.entities, tolerance);

  const [markups, objects] = await Promise.all([
    allRows<{ id: string; kind: string; geometry: Json }>((a, b) =>
      db
        .from('markup')
        .select('id, kind, geometry')
        .eq('tenant_id', input.tenantId)
        .eq('project_id', input.projectId)
        .eq('target', 'reference')
        .eq('target_id', referenceId)
        .order('id')
        .range(a, b),
    ),
    allRows<{ object_id: string; type: string; data: Json }>((a, b) =>
      db
        .from('model_object')
        .select('object_id, type, data')
        .eq('tenant_id', input.tenantId)
        .eq('project_id', input.projectId)
        .eq('deleted', false)
        .order('object_id')
        .range(a, b),
    ),
  ]);
  const alignment = isAlignment(to.alignment) ? to.alignment : null;
  const onPlan = objects.filter((o) => {
    const level = (o.data as { level?: unknown } | null)?.level;
    return typeof level === 'string' && (to.floor_id === null || level === to.floor_id);
  });
  const affected = markAffected({
    changes,
    oldEntities: before.entities,
    newEntities: after.entities,
    markups: markups.map((m) => ({ id: m.id, shapes: markupShapes(m.kind, m.geometry, after.inchesPerUnit) })),
    objects: onPlan.map((o) => ({ id: o.object_id, shapes: objectShapes(o.type, o.data, alignment) })),
    toleranceIn: tolerance,
  });

  const { data, error } = await db
    .from('reference_diff')
    .upsert(
      {
        tenant_id: input.tenantId,
        project_id: input.projectId,
        reference_id: referenceId,
        from_version_id: input.fromVersionId,
        to_version_id: input.toVersionId,
        status: 'ready',
        error: null,
        changes: affected.changes as unknown as NonNullable<Json>,
        affected_markup_ids: affected.markupIds,
        affected_object_ids: affected.objectIds,
        tolerance_used: tolerance,
        built_at: new Date().toISOString(),
      },
      { onConflict: 'reference_id,from_version_id,to_version_id' },
    )
    .select('id')
    .single();
  if (error) throw error;
  return { diffId: data.id };
}

/** Stores the pair as failed with a stable code (a pair that names no ready versions of one reference is skipped). */
export async function markReferenceDiffFailed(db: Db, input: DiffPairInput, code: string): Promise<void> {
  const { data } = await db
    .from('reference_drawing')
    .select('id, reference_id')
    .eq('tenant_id', input.tenantId)
    .eq('project_id', input.projectId)
    .in('id', [input.fromVersionId, input.toVersionId]);
  const rows = data ?? [];
  const refs = new Set(rows.map((r) => r.reference_id));
  if (rows.length !== 2 || refs.size !== 1 || input.fromVersionId === input.toVersionId) return;
  const { error } = await db.from('reference_diff').upsert(
    {
      tenant_id: input.tenantId,
      project_id: input.projectId,
      reference_id: rows[0].reference_id as string,
      from_version_id: input.fromVersionId,
      to_version_id: input.toVersionId,
      status: 'failed',
      error: code,
      changes: [] as NonNullable<Json>,
      affected_markup_ids: [],
      affected_object_ids: [],
      built_at: null,
    },
    { onConflict: 'reference_id,from_version_id,to_version_id' },
  );
  if (error) throw error;
}
