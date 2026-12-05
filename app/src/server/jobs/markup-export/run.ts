// EZD-911 (S11 Export markup "Runs export job; produces file for download or send"; 08 Exports "Markup back to architect
// | PDF overlay or DXF layer | Markup layer only"; vault/build/assumptions/EZD-911.md Settled "What is exported",
// "DXF", "PDF page and scale", "Revision legend", "Flow"): the markup run of the export job (kind `export`, payload
// `{ markup: { versionId, format } }`; handlers/pdf-export.ts hands it here), so its file downloads as the other exports.
//
// With the secret key, every query filtered by the job's tenant and project:
// 1. The version (reference_drawing row `versionId`, ready) and its reference (reference_id), units and file name.
// 2. Every markup of the reference (target reference, target_id the reference id: clouds, comments, arrows, text and
//    dims), in creation order, with each author's name.
// 3. DXF: the markup alone (write-markup-dxf.ts) in the file's own units and coordinates.
//    PDF: the version's model-space linework, re-read from its uploaded DXF by the EZD-909a reader, gray, the markup
//    red over it, and the revision legend (write-markup-pdf.ts).
// 4. One file at <tenant>/<project>/<job>/markup.{pdf|dxf} in the exports bucket.
// Safe to run twice: the path is fixed by the job id and written with upsert.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../db/database.types';
import { readObject } from '../../storage/objects';
import { readJobSourceFiles } from '../../storage/source-files';
import { JobError } from '../errors';
import { readReferenceEntities, ReferenceReadError } from '../reference-dxf/convert';
import { commentText, EXPORTED_KINDS, writeMarkupDxf, type ExportMarkup, type ExportedKind } from './write-markup-dxf';
import { writeMarkupPdf, type ReferenceText } from './write-markup-pdf';
import type { MarkupFormat } from './formats';

type Db = SupabaseClient<Database>;

export { MARKUP_FORMATS, type MarkupFormat } from './formats';
export type MarkupExportPayload = { versionId: string; format: MarkupFormat };

export const MARKUP_FILE_KEY = 'markup';
export const MARKUP_CONTENT_TYPE: Record<MarkupFormat, string> = { pdf: 'application/pdf', dxf: 'application/dxf' };

// Words printed in the PDF (wording for Josh, vault/build/assumptions/EZD-911.md).
export const NOT_TO_SCALE = 'Not to scale';

// reference_drawing.units to the DXF $INSUNITS code and inches per unit (convert.ts UNITS; unitless reads as inches).
export const UNIT_CODES: Record<string, { insUnits: number; inchesPerUnit: number }> = {
  unitless: { insUnits: 0, inchesPerUnit: 1 },
  inches: { insUnits: 1, inchesPerUnit: 1 },
  feet: { insUnits: 2, inchesPerUnit: 12 },
  millimeters: { insUnits: 4, inchesPerUnit: 1 / 25.4 },
  centimeters: { insUnits: 5, inchesPerUnit: 1 / 2.54 },
  meters: { insUnits: 6, inchesPerUnit: 1 / 0.0254 },
};

const PAGE = 1000;

/** "A-101_FloorPlan_RevC markup.pdf": the reference file's name without its extension (a slash read as a folder is a dash). */
export function markupFileName(sourceName: string, format: MarkupFormat): string {
  const base = sourceName.trim().replace(/\.dxf$/i, '').replace(/[\\/]/g, '-') || 'Reference';
  return `${base} markup.${format}`;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The revision legend's lines (Settled "Revision legend"); a version with no letter leaves "Arch rev" out. */
export function markupLegend(input: {
  revLabel: string | null;
  fileName: string;
  company: string;
  date: string;
  markups: readonly ExportMarkup[];
}): string[] {
  const clouds = input.markups.filter((m) => m.kind === 'cloud').length;
  const comments = input.markups
    .filter((m) => m.kind === 'comment')
    .sort((a, b) => (a.number ?? 0) - (b.number ?? 0));
  const head =
    input.revLabel === null || input.revLabel === ''
      ? `Markup on ${input.fileName}`
      : `Markup on Arch rev ${input.revLabel} · ${input.fileName}`;
  return [
    head,
    `${input.company} · ${input.date}`,
    `${plural(clouds, 'cloud', 'clouds')} · ${plural(comments.length, 'comment', 'comments')}`,
    ...comments.map((m) => `${m.number ?? ''} ${commentText(m)}`.trim()),
  ];
}

export type MarkupFile = { name: string; key: string; sheets: string[]; bucket: 'exports'; path: string };

type VersionRow = {
  id: string;
  reference_id: string | null;
  status: string;
  rev_label: string | null;
  units: string | null;
  source_file_id: string;
  source_file: { original_name: string | null } | null;
};

async function readVersion(db: Db, tenantId: string, projectId: string, versionId: string): Promise<VersionRow> {
  const { data, error } = await db
    .from('reference_drawing')
    .select('id, reference_id, status, rev_label, units, source_file_id, source_file(original_name)')
    .eq('tenant_id', tenantId)
    .eq('project_id', projectId)
    .eq('id', versionId)
    .maybeSingle();
  if (error) throw error;
  const row = data as unknown as VersionRow | null;
  if (row === null || row.status !== 'ready') throw new JobError('reference_not_found', { retry: false });
  return row;
}

/** Every markup of the reference that is sent back, in creation order, with its author's name. */
export async function readExportMarkups(
  db: Db,
  input: { tenantId: string; projectId: string; referenceId: string },
): Promise<ExportMarkup[]> {
  const rows: {
    kind: string;
    geometry: unknown;
    text: string | null;
    number: number | null;
    author_app_user_id: string | null;
  }[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db
      .from('markup')
      .select('kind, geometry, text, number, author_app_user_id')
      .eq('tenant_id', input.tenantId)
      .eq('project_id', input.projectId)
      .eq('target', 'reference')
      .eq('target_id', input.referenceId)
      .in('kind', [...EXPORTED_KINDS])
      .order('created_at')
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < PAGE) break;
  }
  const authorIds = [...new Set(rows.map((r) => r.author_app_user_id).filter((id): id is string => id !== null))];
  const names = new Map<string, string | null>();
  for (let i = 0; i < authorIds.length; i += PAGE) {
    const { data, error } = await db.from('app_user').select('id, name').in('id', authorIds.slice(i, i + PAGE));
    if (error) throw error;
    for (const u of data) names.set(u.id, u.name);
  }
  return rows.map((r) => ({
    kind: r.kind as ExportedKind,
    geometry:
      typeof r.geometry === 'object' && r.geometry !== null && !Array.isArray(r.geometry)
        ? (r.geometry as Record<string, unknown>)
        : {},
    text: r.text,
    number: r.number,
    authorName: r.author_app_user_id === null ? null : (names.get(r.author_app_user_id) ?? null),
  }));
}

/** MTEXT's text without its formatting codes: paragraph breaks as spaces, other codes and grouping braces dropped. */
export function plainMText(value: string): string {
  return value
    .replace(/\\P/g, ' ')
    .replace(/\\[A-Za-z][^;\\{}]*;/g, '')
    .replace(/\\[A-Za-z]/g, '')
    .replace(/[{}]/g, '')
    .trim();
}

// The version's model-space linework (segments x0 y0 x1 y1, file inches) and its TEXT and MTEXT labels, re-read from
// its uploaded DXF.
async function referenceSegments(
  db: Db,
  input: { tenantId: string; projectId: string; sourceFileId: string },
): Promise<{ segs: number[]; texts: ReferenceText[]; inchesPerUnit: number }> {
  const [file] = await readJobSourceFiles(db, { tenantId: input.tenantId, projectId: input.projectId }, [
    input.sourceFileId,
  ]);
  if (!file || !file.uploaded) throw new JobError('source_missing', { retry: false });
  let bytes: Uint8Array | null;
  try {
    bytes = await readObject(db, { bucket: 'sources', path: file.storagePath });
  } catch {
    throw new JobError('storage_unavailable', { retry: true });
  }
  if (!bytes) throw new JobError('source_missing', { retry: false });
  let read: Awaited<ReturnType<typeof readReferenceEntities>>;
  try {
    read = await readReferenceEntities(bytes);
  } catch (e) {
    if (e instanceof ReferenceReadError) throw new JobError(e.code, { retry: false });
    throw e;
  }
  const segs: number[] = [];
  const texts: ReferenceText[] = [];
  // Space 0 is model space (convert.ts referenceSpaces: model first).
  for (const e of read.entities) {
    if (e.space !== 0) continue;
    for (const v of e.segs) segs.push(v);
    const at = e.points[0];
    if (e.value === null || at === undefined) continue;
    // convert.ts entitySignature: TEXT shape [mirror, height, rotation, ...]; MTEXT [height, rotation, ...] (inches).
    if (e.type === 'TEXT')
      texts.push({ at, heightIn: e.shape[1] ?? 0, rotationDeg: e.shape[2] ?? 0, value: e.value });
    else if (e.type === 'MTEXT')
      texts.push({ at, heightIn: e.shape[0] ?? 0, rotationDeg: e.shape[1] ?? 0, value: plainMText(e.value) });
  }
  return { segs, texts, inchesPerUnit: read.inchesPerUnit };
}

export async function writeMarkupFile(
  db: Db,
  input: {
    tenantId: string;
    projectId: string;
    dir: string;
    createdAt: string;
    versionId: string;
    format: MarkupFormat;
  },
): Promise<MarkupFile> {
  const version = await readVersion(db, input.tenantId, input.projectId, input.versionId);
  const referenceId = version.reference_id ?? version.id;
  const fileName = version.source_file?.original_name ?? 'Reference.dxf';
  const markups = await readExportMarkups(db, { tenantId: input.tenantId, projectId: input.projectId, referenceId });
  const name = markupFileName(fileName, input.format);

  let bytes: Uint8Array;
  if (input.format === 'dxf') {
    const units = UNIT_CODES[version.units ?? 'unitless'] ?? UNIT_CODES.unitless!;
    bytes = new TextEncoder().encode(writeMarkupDxf({ ...units, markups }));
  } else {
    const [tenant, reference] = await Promise.all([
      db.from('tenant').select('name').eq('id', input.tenantId).maybeSingle(),
      referenceSegments(db, {
        tenantId: input.tenantId,
        projectId: input.projectId,
        sourceFileId: version.source_file_id,
      }),
    ]);
    if (tenant.error) throw tenant.error;
    bytes = await writeMarkupPdf({
      title: name.replace(/\.pdf$/, ''),
      segs: reference.segs,
      texts: reference.texts,
      markups,
      inchesPerUnit: reference.inchesPerUnit,
      legend: markupLegend({
        revLabel: version.rev_label,
        fileName,
        company: tenant.data?.name ?? '',
        date: input.createdAt.slice(0, 10),
        markups,
      }),
      notToScale: NOT_TO_SCALE,
    });
  }

  const path = `${input.dir}/${MARKUP_FILE_KEY}.${input.format}`;
  const { error } = await db.storage
    .from('exports')
    .upload(path, bytes, { contentType: MARKUP_CONTENT_TYPE[input.format], upsert: true });
  if (error) throw new JobError('storage_unavailable', { retry: true });
  return { name, key: MARKUP_FILE_KEY, sheets: [], bucket: 'exports', path };
}
