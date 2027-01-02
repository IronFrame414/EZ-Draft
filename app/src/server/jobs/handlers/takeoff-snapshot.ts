// EZD-1611c (AC-EZD-1611c-2; 03c takeoff; 07 takeoff.updated; 11 Where each output is produced; 13b R8;
// vault/build/assumptions/EZD-1611c.md Settled "When and how the row is written", "The takeoff table"): the
// takeoff_snapshot job. The model_version trigger queues one when a version's is_sent turns true (migration
// 20261207140000_takeoff_snapshot.sql), and the permit_revision trigger when a version is issued as Rev N
// (20261207140001_takeoff_snapshot_at_issue.sql; S19 step 3, 13b R8), payload { modelVersionId }. One job per version.
//
// With the secret key, so every query is filtered by the job's tenant and project. The run reads the frozen version's
// objects (model_json) and the project's Defaults at that time (the project's own copy of the waste factors first, then
// the company's, Q-0697 03), runs the same takeoff functions the Takeoff panel's worker runs (workers/takeoff-job.ts)
// and stores the lines through public.save_takeoff_snapshot, which writes the row and the takeoff.updated event_log
// row together. model_version_id is unique, so a retry or a second run stores nothing more and writes no second
// event. The result names the version and the line count only, the same on every run.
// EZD-2179 (09i Floor tile "Boxes = SF / the catalog item's coverage per box"): the run also reads the coverage per box
// (install_specs.boxCoverage) of the company's catalog items and this project's own items, so a tile line whose finish
// item has one divides by it, as the panel does.
// EZD-3134 (AC-EZD-3134-1 to -4; vault/build/assumptions/EZD-3134.md): the run also reads the project's selections'
// names and kinds (never their data, links or prices), so a sent version's takeoff has the Selections lines the panel
// shows; a Selections line stores its selection's name as its label.
// EZD-2242 (spec readiness audit 2027-01-02 R3; AC-EZD-2242-1 to -4): and the takeoff items of the catalog items the
// version links (only those, this company's library or this project's items), so each placed item adds its takeoff
// item lines and a device whose item names a box type counts under it, as the panel does. A takeoff item line stores
// its name as its label.
import { z } from 'zod';
import type { TakeoffAnyLine } from '@ezdraft/geometry/takeoff';
import { catalogTakeoffSettings, modelCatalogItemIds } from '../../../lib/catalog/creates-takeoff';
import {
  catalogSpecOf,
  tileBoxCoverage,
  type CatalogSpec,
} from '../../../lib/catalog/catalog-specs';
import { effectiveDefaults } from '../../../lib/defaults/values';
import { runTakeoff, takeoffSettingsFrom } from '../../../workers/takeoff-job';
import { loadCatalogTakeoffItems } from '../../catalog/takeoff-items';
import { projectCopyOf } from '../../defaults/defaults';
import type { Json } from '../../db/database.types';
import { createJobsDbClient } from '../db';
import { JobError } from '../errors';
import type { JobHandler } from '../registry';

export type TakeoffSnapshotPayload = { modelVersionId: string };
export type TakeoffSnapshotResult = { modelVersionId: string; lines: number };

// One stored line (assumptions EZD-1611c "Stored line shape"): the takeoff line as the panel shows it, with the
// label left to the Takeoff screen (the key names it) and no catalog item yet. Quantities only, no money.
// EZD-3134: a Selections line's label is its selection's name.
export type StoredTakeoffLine = {
  roomId: string | null;
  roomName: string | null;
  trade: string;
  item: string;
  key: string | null;
  label: string | null;
  unit: string;
  qty: number;
  waste: { material: string; pct: number | null } | null;
  total: number | null;
  order: { unit: string; value: number | null } | null;
  catalogItemId: null;
  sourceIds: string[];
};

export function storedTakeoffLine(l: TakeoffAnyLine): StoredTakeoffLine {
  return {
    roomId: l.roomId,
    roomName: l.roomName,
    trade: l.trade,
    item: l.item,
    key: 'key' in l ? l.key : null,
    label: 'name' in l ? l.name : null,
    unit: l.unit,
    qty: l.qty,
    waste: l.waste,
    total: l.total,
    order: l.count,
    catalogItemId: null,
    sourceIds: l.sourceIds,
  };
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export const takeoffSnapshotHandler: JobHandler<
  TakeoffSnapshotPayload,
  never,
  TakeoffSnapshotResult
> = {
  kind: 'takeoff_snapshot',
  payload: z.strictObject({ modelVersionId: z.uuid() }),
  result: z.object({ modelVersionId: z.uuid(), lines: z.number().int().min(0) }),
  maxAttempts: 5,
  async run(ctx) {
    const projectId = ctx.job.project_id;
    if (!projectId) throw new JobError('invalid_payload', { retry: false });
    const tenantId = ctx.job.tenant_id;
    const versionId = ctx.payload.modelVersionId;
    const db = createJobsDbClient();

    const [version, tenant, project, revision, items, selectionRows] = await Promise.all([
      db
        .from('model_version')
        .select('model_json, schema_version, is_sent')
        .eq('tenant_id', tenantId)
        .eq('project_id', projectId)
        .eq('id', versionId)
        .maybeSingle(),
      db.from('tenant').select('defaults').eq('id', tenantId).maybeSingle(),
      db
        .from('project')
        .select('settings')
        .eq('tenant_id', tenantId)
        .eq('id', projectId)
        .maybeSingle(),
      db
        .from('permit_revision')
        .select('id')
        .eq('tenant_id', tenantId)
        .eq('project_id', projectId)
        .eq('model_version_id', versionId)
        .maybeSingle(),
      db
        .from('catalog_item')
        .select('id, install_specs')
        .eq('tenant_id', tenantId)
        .or(`project_id.is.null,project_id.eq.${projectId}`)
        .not('install_specs->boxCoverage', 'is', null),
      // EZD-3134: the project's selections, name and kind only.
      db
        .from('material_selection')
        .select('id, name, kind')
        .eq('tenant_id', tenantId)
        .eq('project_id', projectId),
    ]);
    if (version.error) throw version.error;
    if (tenant.error) throw tenant.error;
    if (project.error) throw project.error;
    if (revision.error) throw revision.error;
    if (items.error) throw items.error;
    if (selectionRows.error) throw selectionRows.error;
    // A version sent to the client (Version N) or issued as a permit revision (Rev N).
    const frozen = version.data !== null && (version.data.is_sent || revision.data !== null);
    if (version.data === null || !frozen || project.data === null)
      throw new JobError('version_not_found', { retry: false });

    const doc = version.data.model_json as { objects?: unknown } | null;
    const objects = Array.isArray(doc?.objects) ? doc.objects : [];
    const stored = isObject(tenant.data?.defaults) ? tenant.data.defaults : {};
    const eff = effectiveDefaults(stored, projectCopyOf(project.data.settings));
    const specs: Record<string, CatalogSpec> = {};
    for (const row of items.data ?? []) {
      const spec = catalogSpecOf(row.install_specs);
      if (spec !== null) specs[row.id] = spec;
    }
    // EZD-2242: the takeoff items of the catalog items the version links, and only those, in this company.
    const itemRows = await loadCatalogTakeoffItems(
      db,
      modelCatalogItemIds(objects.filter(isObject) as { data: unknown }[]),
      { projectId, tenantId },
    );
    const settings = {
      ...takeoffSettingsFrom((key) => eff[key]),
      tileBoxSqFtByItem: tileBoxCoverage(specs),
      ...catalogTakeoffSettings(itemRows),
    };
    // EZD-3097: a sent version's stored takeoff is all work (every object not Demo).
    const selections = Object.fromEntries(
      (selectionRows.data ?? []).map((r) => [r.id, { name: r.name, kind: r.kind }]),
    );
    const lines = runTakeoff({ objects, settings, scope: 'all', selections }).map(
      storedTakeoffLine,
    );

    const { error } = await db.rpc('save_takeoff_snapshot', {
      p_tenant: tenantId,
      p_project: projectId,
      p_version: versionId,
      p_lines: lines as unknown as Json,
      p_schema_version: version.data.schema_version,
    });
    if (error) throw error;
    return { done: { modelVersionId: versionId, lines: lines.length } };
  },
};
