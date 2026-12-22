// EZD-302 (phase-03 EZD-302: "write import_session items; runs as a background job and emits import.ready when
// detection finishes"; 07 import.completed row "Detection finishing is import.ready"): the import job. The payload
// names the source files the import started from (EZD-301 import.started); each Polycam floor plan DXF among them
// is read from Storage, detected, and written as one import_session with its items. A GLB is a reference underlay
// only (08), read on demand by app/src/lib/imports/polycam-glb (EZD-303), so this job skips it. Other kinds wait
// for their own tickets (PDF EZD-304/305, DXF layer map EZD-306) and are skipped. Runs with the secret key, so every
// query is filtered by the job's tenant and project. Safe to run twice: a source file that already has a session
// for this job keeps it, and import.ready is emitted only by the run that wrote a session. An unreadable file
// gives a failed session with a stable code (S02 States Error).
// EZD-306 (S01 DXF: conversion choice; R26 R25): an architect or supplier DXF (kind dxf) named in dxfFiles is
// detected the same way, from only the layers the user chose and with the role each was given; its session's
// source_kind is dxf. A dxf file without a choice is a reference only and gets no session.
// EZD-305 (S01 PDF: detect type; S02 States Empty): a PDF (kind pdf) is read on its calibrated page (page 1 without a
// scale) and its wall lines detected (pdf-walls/detect); source_kind pdf. A scanned PDF has no lines, so its session is
// ready with no items, which Import review shows as "Nothing detected" (EZD-314).
// EZD-915 (S12 Supplier PDF import; S02 States "Supplier kitchen PDF"): a supplier PDF (kind supplier_pdf) is read on
// every page (page 1 the plan, later pages elevations) for walls and labelled cabinets (supplier-pdf/detect); its
// session's source_kind is supplier and import.ready counts its cabinets. A scanned supplier PDF gives no items.
// EZD-916 (S12 Order report import; Decisions 2; vault/build/assumptions.md EZD-916): an order report (kind
// order_report) is read for its lines with pdf.js text and one Claude call (order-report/read); its session's
// source_kind is supplier (the import_session check has no other fitting kind), its items are order lines and its
// summary counts them as lines. import.ready's counts stay walls, openings and rooms (an order line is none of them).
// EZD-906 (S11 Convert layer, Tool: Convert; R26 R25; vault/build/assumptions/EZD-906.md Settled "How a conversion
// starts"): a reference conversion names its reference version's DXF in `reference`, with the chosen layers and the
// picked entities. That file is read through server/references/reference-convert.ts (model space, the reference's
// alignment, the same detector) into a dxf session like EZD-306's.
// EZD-1702 (11 Performance "DXF size limits"): a Polycam or DXF drawing with more entities than the company's Defaults
// allow is not read; its session is failed with code too_many_entities and summary { entities, limit }.
// EZD-2182 (audit 2026-12-17 N11): with import.ready the member who started the import gets an in-app notification.
// EZD-3152 (decision "Spec Q3. Layout import": automatic detection, then "a review step where the user confirms or
// corrects before it becomes the model"): a plan image (kind plan_image, EZD-3073) is read with the sketch read
// (layout.read_sketch, EZD-3150); its session's source_kind is layout and its items are the read's corners, walls,
// openings and written dimensions (lib/imports/layout-review.ts layoutItems). A read that answers unreadable gives a
// failed session with code sketch_unreadable. import.ready counts its walls and openings.
// EZD-3154 (spec "Starting a model" item 2): a plan image named in toScaleIds is read as drawn to scale: its stored
// calibration (EZD-3073, one point is one image pixel) gives the session summary scale { inchesPerPixel }, which the
// review solves with. With no calibration the session fails scale_not_set before any AI read.
import { z } from 'zod';
import {
  DXF_LAYER_NAME_MAX,
  DXF_LAYER_ROLES,
  DXF_LAYERS_MAX,
  type DxfLayerChoice,
} from '../../../lib/imports/dxf-layers';
import { emit } from '../../events';
import { detectPolycamDxf, type Detection, type LayerMap } from '../polycam-dxf/detect';
import { layerMapFromChoice } from '../polycam-dxf/layer-choice';
import { DxfReadError, readDxf } from '../polycam-dxf/read-dxf';
import { detectPdfWalls } from '../pdf-walls/detect';
import { PdfReadError, readPdfPage, readPdfPages } from '../pdf-walls/read-pdf';
import { readOrderReport } from '../order-report/read';
import { sketchReadPurpose } from '../ai-purposes/sketch-read';
import { layoutItems } from '../../../lib/imports/layout-review';
import { inchesPerPoint } from '../../../lib/imports/scale-calibration';
import { detectSupplierPdf, type SupplierDetection } from '../supplier-pdf/detect';
import { readObject } from '../../storage/objects';
import { readJobPdfCalibration, readJobSourceFiles } from '../../storage/source-files';
import { createJobsDbClient } from '../db';
import { JobError } from '../errors';
import { DxfEntityLimitError } from '../../../lib/defaults/dxf-limits';
import { readTenantDxfLimits } from '../../defaults/defaults';
import type { JobHandler } from '../registry';
import { ReferenceReadError } from '../reference-dxf/convert';
import {
  detectReference,
  importReferenceSchema,
  readJobReferenceAlignment,
  readJobSelection,
  type ImportReference,
} from '../../references/reference-convert';

// EZD-307: meshFileIds (Polycam GLBs of the same import) are not read here; Import review reads them from the payload.
export type ImportDxfFile = { sourceFileId: string; layers: DxfLayerChoice[] };
export type ImportPayload = {
  sourceFileIds: string[];
  meshFileIds?: string[];
  dxfFiles?: ImportDxfFile[];
  reference?: ImportReference;
  /** EZD-3154: the plan images among sourceFileIds read as drawn to scale (the rest are hand sketches). */
  toScaleIds?: string[];
};
export type ImportResult = { importSessionIds: string[] };

export const IMPORT_MAX_FILES = 20;

export const dxfLayerChoiceSchema = z.strictObject({
  name: z.string().min(1).max(DXF_LAYER_NAME_MAX),
  role: z.enum(DXF_LAYER_ROLES),
});

export const importDxfFileSchema = z.strictObject({
  sourceFileId: z.uuid(),
  layers: z.array(dxfLayerChoiceSchema).min(1).max(DXF_LAYERS_MAX),
});

export type ImportCounts = { walls: number; openings: number; rooms: number; cabinets?: number };

const hasCabinets = (d: Detection | SupplierDetection): d is SupplierDetection => 'cabinets' in d;

export function detectionItems(d: Detection | SupplierDetection) {
  return [...d.walls, ...d.openings, ...d.rooms, ...(hasCabinets(d) ? d.cabinets : [])];
}

export function detectionCounts(d: Detection | SupplierDetection): ImportCounts {
  const c: ImportCounts = { walls: d.walls.length, openings: d.openings.length, rooms: d.rooms.length };
  if (hasCabinets(d)) c.cabinets = d.cabinets.length;
  return c;
}

async function detectPdf(
  db: ReturnType<typeof createJobsDbClient>,
  scope: { tenantId: string; projectId: string },
  sourceFileId: string,
  bytes: Uint8Array,
): Promise<Detection> {
  const calibration = await readJobPdfCalibration(db, scope, sourceFileId);
  const page = await readPdfPage(bytes, calibration?.page ?? 1);
  return detectPdfWalls(page, calibration);
}

export const importHandler: JobHandler<ImportPayload, never, ImportResult> = {
  kind: 'import',
  payload: z.object({
    sourceFileIds: z.array(z.uuid()).min(1).max(IMPORT_MAX_FILES),
    meshFileIds: z.array(z.uuid()).max(IMPORT_MAX_FILES).optional(),
    dxfFiles: z.array(importDxfFileSchema).max(IMPORT_MAX_FILES).optional(),
    reference: importReferenceSchema.optional(),
    toScaleIds: z.array(z.uuid()).max(IMPORT_MAX_FILES).optional(),
  }),
  result: z.object({ importSessionIds: z.array(z.uuid()) }),
  async run(ctx) {
    const projectId = ctx.job.project_id;
    if (!projectId) throw new JobError('invalid_payload', { retry: false });
    const tenantId = ctx.job.tenant_id;
    const db = createJobsDbClient();

    const files = await readJobSourceFiles(db, { tenantId, projectId }, ctx.payload.sourceFileIds);
    const byId = new Map(files.map((f) => [f.id.toLowerCase(), f]));
    const choices = new Map(
      (ctx.payload.dxfFiles ?? []).map((d) => [d.sourceFileId.toLowerCase(), d.layers]),
    );
    // Each file to detect, with the layer map it is read with (undefined: the Polycam layer names).
    const scans: Array<{
      file: (typeof files)[number];
      sourceKind: 'scan' | 'dxf' | 'pdf' | 'supplier' | 'layout';
      layerMap?: LayerMap;
      orderReport?: true;
      reference?: ImportReference;
    }> = [];
    const reference = ctx.payload.reference;
    const toScaleIds = new Set((ctx.payload.toScaleIds ?? []).map((i) => i.toLowerCase()));
    for (const id of ctx.payload.sourceFileIds) {
      const file = byId.get(id.toLowerCase());
      if (!file || !file.uploaded) continue;
      if (file.kind === 'polycam_dxf') scans.push({ file, sourceKind: 'scan' });
      if (file.kind === 'pdf') scans.push({ file, sourceKind: 'pdf' });
      if (file.kind === 'supplier_pdf') scans.push({ file, sourceKind: 'supplier' });
      if (file.kind === 'order_report') scans.push({ file, sourceKind: 'supplier', orderReport: true });
      if (file.kind === 'plan_image') scans.push({ file, sourceKind: 'layout' });
      const chosen = choices.get(id.toLowerCase());
      if (file.kind === 'dxf' && reference && reference.sourceFileId.toLowerCase() === id.toLowerCase()) {
        scans.push({ file, sourceKind: 'dxf', reference });
      } else if (file.kind === 'dxf' && chosen) {
        scans.push({ file, sourceKind: 'dxf', layerMap: layerMapFromChoice(chosen) });
      }
    }

    // EZD-1702: the company's DXF entity limit, read once when a DXF is to be read.
    const maxEntities = scans.some((s) => s.sourceKind === 'scan' || (s.sourceKind === 'dxf' && !s.reference))
      ? (await readTenantDxfLimits(db, tenantId)).maxEntities
      : undefined;
    const ids: string[] = [];
    const written: string[] = [];
    const counts: ImportCounts = { walls: 0, openings: 0, rooms: 0 };
    for (const { file, sourceKind, layerMap, orderReport, reference: ref } of scans) {
      const { data: existing, error: existingError } = await db
        .from('import_session')
        .select('id, status')
        .eq('tenant_id', tenantId)
        .eq('job_id', ctx.job.id)
        .eq('source_file_id', file.id)
        .maybeSingle();
      if (existingError) throw existingError;
      if (existing && existing.status !== 'detecting') {
        ids.push(existing.id);
        continue;
      }

      let row: {
        status: 'ready' | 'failed';
        items: unknown[];
        summary: object;
        error: string | null;
      };
      // EZD-3152: the sketch read opens the stored image itself (inside the job's company and project).
      const bytes =
        sourceKind === 'layout'
          ? null
          : await readObject(db, { bucket: 'sources', path: file.storagePath });
      // EZD-3154: a plan image read as drawn to scale needs its calibration, read before the AI read is paid for.
      const toScale = sourceKind === 'layout' && toScaleIds.has(file.id.toLowerCase());
      const calibration = toScale ? await readJobPdfCalibration(db, { tenantId, projectId }, file.id) : null;
      if (toScale && calibration === null) {
        row = { status: 'failed', items: [], summary: {}, error: 'scale_not_set' };
      } else if (sourceKind === 'layout') {
        const read = await sketchReadPurpose.run(ctx, {
          image: { bucket: 'sources', path: file.storagePath },
        });
        if (read.status === 'unreadable') {
          row = { status: 'failed', items: [], summary: {}, error: 'sketch_unreadable' };
        } else {
          const c = { walls: read.walls.length, openings: read.openings.length, rooms: 0 };
          counts.walls += c.walls;
          counts.openings += c.openings;
          const summary = calibration ? { ...c, scale: { inchesPerPixel: inchesPerPoint(calibration) } } : c;
          row = { status: 'ready', items: layoutItems(read), summary, error: null };
        }
      } else if (!bytes) {
        row = { status: 'failed', items: [], summary: {}, error: 'source_missing' };
      } else if (ref) {
        const placed = await readJobReferenceAlignment(db, { tenantId, projectId }, ref);
        if (!placed.found) {
          row = { status: 'failed', items: [], summary: {}, error: 'reference_not_found' };
        } else {
          const picks = await readJobSelection(db, { tenantId, projectId }, ref);
          if (picks === null) {
            row = { status: 'failed', items: [], summary: {}, error: 'selection_missing' };
          } else {
            try {
              const detection = await detectReference(
                bytes,
                { layers: ref.layers, picks },
                placed.alignment,
              );
              const c = detectionCounts(detection);
              counts.walls += c.walls;
              counts.openings += c.openings;
              counts.rooms += c.rooms;
              row = { status: 'ready', items: detectionItems(detection), summary: c, error: null };
            } catch (e) {
              if (!(e instanceof ReferenceReadError)) throw e;
              row = { status: 'failed', items: [], summary: {}, error: e.code };
            }
          }
        }
      } else if (orderReport) {
        try {
          const lines = await readOrderReport(ctx, await readPdfPages(bytes));
          row = { status: 'ready', items: lines, summary: { lines: lines.length }, error: null };
        } catch (e) {
          if (!(e instanceof PdfReadError)) throw e;
          row = { status: 'failed', items: [], summary: {}, error: e.code };
        }
      } else {
        try {
          const detection =
            sourceKind === 'pdf'
              ? await detectPdf(db, { tenantId, projectId }, file.id, bytes)
              : sourceKind === 'supplier'
                ? detectSupplierPdf(await readPdfPages(bytes))
                : detectPolycamDxf(
                    readDxf(bytes, maxEntities !== undefined ? { maxEntities } : {}),
                    layerMap ? { layerMap } : {},
                  );
          const c = detectionCounts(detection);
          counts.walls += c.walls;
          counts.openings += c.openings;
          counts.rooms += c.rooms;
          if (c.cabinets !== undefined) counts.cabinets = (counts.cabinets ?? 0) + c.cabinets;
          row = { status: 'ready', items: detectionItems(detection), summary: c, error: null };
        } catch (e) {
          // EZD-1702: a DXF over the company's entity limit gives a failed session with the count and the limit, so
          // Import review names them; no item is stored.
          if (e instanceof DxfEntityLimitError) {
            row = {
              status: 'failed',
              items: [],
              summary: { entities: e.entities, limit: e.limit },
              error: e.code,
            };
          } else {
            if (!(e instanceof DxfReadError) && !(e instanceof PdfReadError)) throw e;
            row = { status: 'failed', items: [], summary: {}, error: e.code };
          }
        }
      }
      const { data: saved, error: saveError } = await db
        .from('import_session')
        .upsert(
          {
            tenant_id: tenantId,
            project_id: projectId,
            source_file_id: file.id,
            job_id: ctx.job.id,
            source_kind: sourceKind,
            status: row.status,
            items: row.items as never,
            summary: row.summary as never,
            error: row.error,
          },
          { onConflict: 'job_id,source_file_id' },
        )
        .select('id')
        .single();
      if (saveError) throw saveError;
      ids.push(saved.id);
      written.push(saved.id);
    }

    if (written.length > 0) {
      await emit(
        'import.ready',
        { projectId, importSessionIds: written, counts },
        { tenantId, projectId, actorId: ctx.job.created_by ?? null },
      );
      // EZD-2182 (07 import.ready "the uploader is notified"): the member who started the import gets the in-app
      // notice "Import ready to review" linking to Import review; once per run that wrote a session, no email.
      const { error: notifyError } = await db.rpc('notify_import_ready', {
        p_tenant: tenantId,
        p_job: ctx.job.id,
      });
      if (notifyError) throw notifyError;
    }
    return { done: { importSessionIds: ids } };
  },
};
