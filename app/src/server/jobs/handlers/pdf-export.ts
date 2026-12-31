// EZD-715 (phase-07 EZD-715 "Background job: writes the PDF directly from each sheet's drawing list (EZD-238) with
// PDFKit, with embedded fonts, following the EZD-028 spike; 24x36 (ARCH D) or 11x17; one bookmark per sheet; not
// password-locked; markup allowed; file name from the profile; supporting documents separate. ... the one-PDF-per-set
// and one-PDF-per-sheet outputs come from the same job run"; 08 Exports Permit set, File name; S13 Validation): the
// export job (kind `export`) for a project's permit or client set.
//
// With the secret key, so every query is filtered by the job's tenant and project. The run:
// 1. The project's address, scope boxes and submittal profile (its own, else the company default, else the S15c
//    defaults), and its live model objects.
// 2. The set (its stored sheet_set object, else the default set, as the Sheets screen reads it), its sheets with the
//    floor copies, and each sheet's viewports (lib/sheets). Each plan viewport's drawing list is built as the sheet
//    worker builds it (workers/sheet-job.ts viewportDrawingList) for its floor (the lowest when it names none or a
//    floor since deleted) and view, in its column of the drawing area.
// 3. The files of the profile's split, or of the split asked for (`split`), named by pdf-export/file-name.ts; each
//    file is written by pdf-export/write-pdf.ts to the exports bucket at <tenant>/<project>/<job>/<key>.pdf, the key
//    being "combined", the sheet number or the discipline (Storage keys stay plain; the display name is in the
//    result).
// Progress is the share of sheets written. Safe to run twice: paths are fixed by job id and key, written with upsert,
// and the result holds no time; its size warnings (EZD-727) hold megabytes to one decimal, the same each run.
// Supporting documents are separate files of their own tickets.
// EZD-717 (AC-EZD-717-1): an issue's job names the frozen version (modelVersionId) and its revision: the objects are
// read from that version's model_json, so an edit made after the issue never reaches the issued PDF. Without a
// revision the permit set's files are named with its draft revision (one more than the newest issued).
// EZD-727 (phase-07 EZD-727; S15c; 08 Department submittal rules; vault/build/assumptions/EZD-727.md): the submittal
// profile is enforced on every file: its stamp box size and place, its TOC sheet in a file of more than one sheet,
// and its max file size: a file over it is split further by whole sheets into the fewest files under it, named
// " part 1", " part 2" (keys "<key>-part-1"); a single sheet over it is written whole and named in the result's
// `warnings`. Flatten on export needs no step of its own: the writer never writes layers (optional content) or
// annotations, so every file is single-layer with no annotations. EZD-3088b: either set prints at its saved size,
// letter, 11x17 or 24x36 (the sheet_set schema), at 72 points per inch (write-pdf.ts pagePoints).
// EZD-718 (09h Revision rules; AC-EZD-718-1): a permit revision after Rev 0 prints its revision clouds around the
// objects it changed (permit_revision.delta_object_ids), less those removed by hand for it (write-pdf.ts drawClouds).
// EZD-913 (08 Exports "CAD | DXF"; assumptions EZD-913 Settled "It runs as an `export` job"): a CAD (DXF) run is
// `{ cad: { level } }` (dxf-export/run.ts): one file, the open floor's plan and the permit set's sheets.
// EZD-911 (S11 Export markup; vault/build/assumptions/EZD-911.md Settled "Flow"): a markup run is
// `{ markup: { versionId, format } }` (markup-export/run.ts): one file, the reference's markup as a PDF overlay or a DXF
// layer.
// EZD-815 (vault/build/assumptions/EZD-815.md Settled "Export entry and job"; AC-EZD-815-1): a detail PDF run is
// `{ detail: { detailId, page } }` (handlers/detail-pdf.ts): one file, the detail's print preview page at 24x36,
// 11x17 or phone.
// EZD-1411 (S17 Save PDF; vault/build/assumptions/EZD-1411.md Settled "Pages and size"): a field pack run is
// `{ fieldPack: { issueId, languages } }` (handlers/field-pack-pdf.ts), queued by the database with every issue: one
// file per language, a page per room.
// EZD-2109 (AC-EZD-2109-1 to -3): every sheet prints its title block values and the revisions table
// (pdf-export/title-block-print.ts).
// EZD-2110 (AC-EZD-2110-1 to -3): A0.0 prints the cover (project block, scope of work, sheet index, general and required
// notes, work-area plan) and the symbol key prints where the set places it (pdf-export/cover-print.ts).
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { SHEET_SET_KINDS, type SheetSetKind, type StoredObject } from '@ezdraft/geometry';
import { draftRevision } from '../../../lib/sheets/sheet-set';
import { profileOf, type SubmittalProfile } from '../../../lib/submittal-profiles/profiles';
import {
  limitBytes,
  megabytes,
  packBySize,
  partKey,
  partName,
  type FileSizeWarning,
} from '../../../lib/submittal-profiles/enforcement';
import type { Database } from '../../db/database.types';
import { nextRevision } from '../../../lib/sheets/revisions';
import { createJobsDbClient } from '../db';
import { JobError } from '../errors';
import {
  DISCIPLINE,
  EXPORT_SPLITS,
  SET_DESCRIPTION,
  exportFiles,
  revisionToken,
  type ExportSplit,
} from '../pdf-export/file-name';
import { buildSetPages } from '../pdf-export/set-pages';
import { draftNoteChanges, revisionPrint, withRevisionClouds } from '../pdf-export/revision-print';
import { loadTitleBlockPrint, withTitleBlocks } from '../pdf-export/title-block-print';
import { readAbbreviations, readSetNotes, withCoverSheet } from '../pdf-export/cover-print';
import { writePdf } from '../pdf-export/write-pdf';
import type { JobHandler } from '../registry';
import { writeScopeFile, type ScopePdfPayload } from './scope-pdf';
import { writeCadFile, type CadExportPayload } from '../dxf-export/run';
import { MARKUP_FORMATS, writeMarkupFile, type MarkupExportPayload } from '../markup-export/run';
import { PREVIEW_PAGES } from '../../../lib/sheets/detail-sheet';
import { writeDetailFile, type DetailPdfPayload } from './detail-pdf';
import { FIELD_PACK_LANGUAGES, writeFieldPackFiles, type FieldPackPdfPayload } from './field-pack-pdf';
import { writeSelectionsFile, type SelectionsPdfPayload } from './selections-pdf';

type Db = SupabaseClient<Database>;

// EZD-735: a Scope PDF run is `{ scope: { versionId } }` (handlers/scope-pdf.ts); every other run prints a set.
// EZD-913: a CAD (DXF) run is `{ cad: { level } }`.
// EZD-911: a markup run is `{ markup: { versionId, format } }`.
export type PdfExportPayload =
  | SetExportPayload
  | { scope: ScopePdfPayload }
  | { cad: CadExportPayload }
  | { markup: MarkupExportPayload }
  | { detail: DetailPdfPayload }
  | { fieldPack: FieldPackPdfPayload }
  // EZD-1212: the Selections PDF of an approved client send, queued by the selection_set insert trigger.
  | { selections: SelectionsPdfPayload };

export type SetExportPayload = {
  set: SheetSetKind;
  // One PDF per set or one per sheet; absent, the submittal profile's file split.
  split?: ExportSplit;
  // The revision the files are named with; absent, the set's draft revision (Rev 0 until first issued, then one more
  // than the newest issued). The issue (EZD-717) passes the number it gives.
  revision?: number;
  // EZD-717: the frozen version to print (the issue's checkpoint); absent, the live working copy.
  modelVersionId?: string;
};

export type PdfExportFile = {
  // The file name the user downloads, ".pdf" included.
  name: string;
  // "combined", the sheet number or the discipline.
  key: string;
  sheets: string[];
  bucket: 'exports';
  path: string;
};

// EZD-727: `warnings` only when a file is over the profile's max file size.
export type PdfExportResult = { files: PdfExportFile[]; warnings?: FileSizeWarning[] };

// EZD-727: the heading of the TOC sheet (wording for Josh, assumptions EZD-727).
export const TOC_TITLE = 'Sheet index';

export const PDF_CONTENT_TYPE = 'application/pdf';
// PostgREST answers at most this many rows per request (supabase/config.toml max_rows).
const PAGE_ROWS = 1000;

// The job's output folder in the exports bucket.
export function pdfExportDir(job: { tenant_id: string; project_id: string; id: string }): string {
  return `${job.tenant_id}/${job.project_id}/${job.id}`;
}

export async function readObjects(db: Db, tenantId: string, projectId: string): Promise<StoredObject[]> {
  const out: StoredObject[] = [];
  for (let from = 0; ; from += PAGE_ROWS) {
    const { data, error } = await db
      .from('model_object')
      .select('object_id, type, schema_version, data')
      .eq('tenant_id', tenantId)
      .eq('project_id', projectId)
      .eq('deleted', false)
      .order('object_id')
      .range(from, from + PAGE_ROWS - 1);
    if (error) throw error;
    for (const r of data)
      out.push({ id: r.object_id, type: r.type, schema_version: r.schema_version, data: r.data });
    if (data.length < PAGE_ROWS) return out;
  }
}

// EZD-717: the objects of one frozen version of the project (its model_json, written by make_checkpoint).
export async function readVersionObjects(
  db: Db,
  tenantId: string,
  projectId: string,
  versionId: string,
): Promise<StoredObject[]> {
  const { data, error } = await db
    .from('model_version')
    .select('model_json')
    .eq('tenant_id', tenantId)
    .eq('project_id', projectId)
    .eq('id', versionId)
    .maybeSingle();
  if (error) throw error;
  if (data === null) throw new JobError('version_not_found', { retry: false });
  const doc = data.model_json as { objects?: unknown } | null;
  const list = Array.isArray(doc?.objects) ? (doc.objects as StoredObject[]) : [];
  return list.filter(
    (o) => typeof o === 'object' && o !== null && typeof o.id === 'string' && typeof o.type === 'string',
  );
}

// EZD-717: the permit set's draft revision: one more than its newest issued revision, 0 before any.
async function nextPermitRevision(db: Db, tenantId: string, projectId: string): Promise<number> {
  const { data, error } = await db
    .from('permit_revision')
    .select('rev_no')
    .eq('tenant_id', tenantId)
    .eq('project_id', projectId)
    .order('rev_no', { ascending: false })
    .limit(1);
  if (error) throw error;
  return nextRevision(data.map((r) => ({ revNo: r.rev_no })));
}

async function readProfile(
  db: Db,
  tenantId: string,
  profileId: string | null,
): Promise<SubmittalProfile | null> {
  let q = db.from('submittal_profile').select('*').eq('tenant_id', tenantId);
  q = profileId === null ? q.eq('is_default', true).is('archived_at', null) : q.eq('id', profileId);
  const { data, error } = await q.order('id').limit(1);
  if (error) throw error;
  const row = data[0];
  return row === undefined ? null : profileOf(row);
}

export const pdfExportHandler: JobHandler<PdfExportPayload, never, PdfExportResult> = {
  kind: 'export',
  payload: z.union([
    z.strictObject({
      set: z.enum(SHEET_SET_KINDS),
      split: z.enum(EXPORT_SPLITS).optional(),
      revision: z.number().int().min(0).max(999).optional(),
      modelVersionId: z.uuid().optional(),
    }),
    // EZD-737: the design option and the renders printed in place of a drawing, each optional.
    z.strictObject({
      scope: z.strictObject({
        versionId: z.uuid().nullable(),
        designOptionId: z.uuid().nullable().optional(),
        before: z.uuid().nullable().optional(),
        after: z.uuid().nullable().optional(),
      }),
    }),
    z.strictObject({ cad: z.strictObject({ level: z.uuid().nullable() }) }),
    z.strictObject({ markup: z.strictObject({ versionId: z.uuid(), format: z.enum(MARKUP_FORMATS) }) }),
    z.strictObject({ detail: z.strictObject({ detailId: z.uuid(), page: z.enum(PREVIEW_PAGES) }) }),
    z.strictObject({ selections: z.strictObject({ sentPackageId: z.uuid() }) }),
    z.strictObject({
      fieldPack: z.strictObject({
        issueId: z.uuid(),
        languages: z.array(z.enum(FIELD_PACK_LANGUAGES)).min(1).max(2),
      }),
    }),
  ]),
  result: z.object({
    files: z.array(
      z.object({
        name: z.string(),
        key: z.string(),
        sheets: z.array(z.string()),
        bucket: z.literal('exports'),
        path: z.string(),
      }),
    ),
    warnings: z
      .array(z.object({ file: z.string(), mb: z.number(), limitMb: z.number(), profile: z.string() }))
      .optional(),
  }),
  maxAttempts: 3,
  async run(ctx) {
    const projectId = ctx.job.project_id;
    if (!projectId) throw new JobError('invalid_payload', { retry: false });
    const tenantId = ctx.job.tenant_id;
    const db = createJobsDbClient();
    const created = typeof ctx.job.created_at === 'string' ? ctx.job.created_at : new Date().toISOString();
    const dir = pdfExportDir({ tenant_id: tenantId, project_id: projectId, id: ctx.job.id });
    const payload = ctx.payload;

    // EZD-735: the Scope PDF, one file.
    if ('scope' in payload) {
      const file = await writeScopeFile(
        db,
        { tenantId, projectId, dir, createdAt: created, ...payload.scope },
        { readObjects, readVersionObjects },
      );
      await ctx.progress(100);
      return { done: { files: [file] } };
    }

    // EZD-913: the CAD (DXF), one file.
    if ('cad' in payload) {
      const file = await writeCadFile(
        db,
        { tenantId, projectId, dir, level: payload.cad.level },
        { readObjects, readVersionObjects },
      );
      await ctx.progress(100);
      return { done: { files: [file] } };
    }

    // EZD-911: the reference's markup, one file.
    if ('markup' in payload) {
      const file = await writeMarkupFile(db, {
        tenantId,
        projectId,
        dir,
        createdAt: created,
        versionId: payload.markup.versionId,
        format: payload.markup.format,
      });
      await ctx.progress(100);
      return { done: { files: [file] } };
    }

    // EZD-815: the detail PDF, one file.
    if ('detail' in payload) {
      const file = await writeDetailFile(
        db,
        { tenantId, projectId, dir, detailId: payload.detail.detailId, page: payload.detail.page },
        { readObjects },
      );
      await ctx.progress(100);
      return { done: { files: [file] } };
    }

    // EZD-1212: the Selections PDF, one file, written under the send (not the job's folder).
    if ('selections' in payload) {
      const file = await writeSelectionsFile(db, { tenantId, projectId, ...payload.selections });
      await ctx.progress(100);
      return { done: { files: [file] } };
    }

    // EZD-1411: the field pack, one file per language.
    if ('fieldPack' in payload) {
      const files = await writeFieldPackFiles(
        db,
        { tenantId, projectId, jobId: ctx.job.id, ...payload.fieldPack },
        { readVersionObjects },
      );
      await ctx.progress(100);
      return { done: { files } };
    }

    const project = await db
      .from('project')
      .select('address, scope_trades, submittal_profile_id')
      .eq('tenant_id', tenantId)
      .eq('id', projectId)
      .maybeSingle();
    if (project.error) throw project.error;
    if (project.data === null) throw new JobError('project_not_found', { retry: false });
    const profile = await readProfile(db, tenantId, project.data.submittal_profile_id);
    const objects =
      payload.modelVersionId === undefined
        ? await readObjects(db, tenantId, projectId)
        : await readVersionObjects(db, tenantId, projectId, payload.modelVersionId);

    // EZD-718: a permit revision after Rev 0 clouds what it changed, its removed objects where they were.
    // (pdf-export/revision-print.ts, shared with the client sheet images of a client send).
    const print =
      payload.set === 'permit' && payload.revision !== undefined && payload.revision >= 1
        ? await revisionPrint(db, { tenantId, projectId, revNo: payload.revision, objects }, readVersionObjects)
        : null;

    // EZD-2032: the set's pages, built in pdf-export/set-pages.ts (shared with the client sheet images).
    const { data, sheets, pages } = await buildSetPages(db, {
      tenantId,
      projectId,
      objects,
      scopeTrades: project.data.scope_trades,
      kind: payload.set,
      stamp: profile,
      ...(print !== null && print.removed.length > 0 ? { removed: print.removed } : {}),
    });

    const rev =
      payload.revision ??
      (data.kind === 'permit' ? await nextPermitRevision(db, tenantId, projectId) : (draftRevision(data) ?? 0));
    // EZD-718 (09h Revision rules; AC-EZD-718-1): a permit revision after Rev 0 prints its clouds: around each object
    // it changed (permit_revision.delta_object_ids) in every viewport that draws it, less those removed by hand for it.
    // EZD-2174 (AC-EZD-2174-1): and around each sheet note it changed, and each manual cloud drawn on the sheet (with
    // no delta before Rev 1), as the Sheets preview.
    // A permit PDF of the live model (the Exports menu: no revision, no version) clouds the revision being drafted, as
    // the preview and the DXF: its manual clouds and its changed notes (pdf-export/revision-print.ts draftNoteChanges).
    if (data.kind === 'permit') {
      const live = print === null && payload.revision === undefined && payload.modelVersionId === undefined;
      const draft = live ? await draftNoteChanges(db, { tenantId, projectId, objects }, readVersionObjects) : null;
      withRevisionClouds(
        pages,
        data,
        print ?? (draft === null ? { revNo: rev, delta: [] } : { revNo: draft.rev ?? rev, delta: draft.changed }),
      );
    }
    // EZD-2109 (AC-EZD-2109-1 to -3): every page prints the title block the Sheets preview shows, with the revisions
    // issued up to the printed one (pdf-export/title-block-print.ts, shared with the client sheet images).
    const [titleBlock, notes, abbreviations] = await Promise.all([
      loadTitleBlockPrint(db, {
        tenantId,
        projectId,
        kind: data.kind,
        revNo: rev,
        requestedAt: created,
        requestedBy: ctx.job.created_by ?? null,
      }),
      readSetNotes(db, tenantId, projectId),
      // EZD-2176: the company's abbreviations, for the key's ABBREVIATIONS list.
      readAbbreviations(db, tenantId),
    ]);
    if (titleBlock !== null) withTitleBlocks(pages, sheets, titleBlock);
    // EZD-2110 (AC-EZD-2110-1 to -3): A0.0 prints the cover's blocks and each sheet the symbol key the set puts on it, as
    // the Sheets preview (pdf-export/cover-print.ts, shared with the client sheet images).
    await withCoverSheet(pages, { data, sheets, objects, titleBlock: titleBlock?.titleBlock ?? null, notes, abbreviations });
    const files = exportFiles(
      profile,
      sheets.map((s) => ({ number: s.number, discipline: DISCIPLINE[s.group] })),
      {
        address: project.data.address,
        description: SET_DESCRIPTION[data.kind],
        rev: revisionToken(rev),
        date: created.slice(0, 10),
      },
      payload.split,
    );

    const storage = db.storage.from('exports');
    const out: PdfExportFile[] = [];
    const warnings: FileSizeWarning[] = [];
    const limit = profile?.maxFileMb == null ? null : limitBytes(profile.maxFileMb);
    const toc = profile?.tocSheet ? { title: TOC_TITLE } : null;
    let written = 0;
    for (const file of files) {
      const render = (numbers: readonly string[]) =>
        writePdf({
          size: data.size,
          title: file.name.replace(/\.pdf$/, ''),
          bookmarks: profile?.bookmarks ?? true,
          toc,
          sheets: numbers.map((n) => pages.get(n)!),
        });
      const parts = await packBySize(file.sheets, limit, render);
      for (const [i, part] of parts.entries()) {
        const split = parts.length > 1;
        const name = split
          ? partName(file.name, i + 1, { upper: profile?.namingUpper ?? false, maxLength: profile?.namingMaxLength ?? null })
          : file.name;
        const key = split ? partKey(file.key, i + 1) : file.key;
        const bytes = part.bytes;
        if (limit !== null && profile !== null && bytes.length > limit)
          warnings.push({ file: name, mb: megabytes(bytes.length), limitMb: profile.maxFileMb!, profile: profile.department });
        const path = `${dir}/${key}.pdf`;
        const { error } = await storage.upload(path, bytes, { contentType: PDF_CONTENT_TYPE, upsert: true });
        if (error) throw new JobError('storage_unavailable', { retry: true });
        out.push({ name, key, sheets: part.items, bucket: 'exports', path });
      }
      written += file.sheets.length;
      await ctx.progress(sheets.length === 0 ? 100 : (written / sheets.length) * 100);
    }
    return { done: warnings.length === 0 ? { files: out } : { files: out, warnings } };
  },
};
