// EZD-132 Step 9 (vault/plans/EZD-132.md Decided startSourceFileUpload, completeSourceFileUpload, View;
// AC-EZD-132-5): a source_file row comes before its object. start checks the input, finds the project through
// the caller's client (RLS: another tenant's or an unlisted project is not found), inserts the row and signs
// the upload; complete checks the object is there with the declared size and stamps uploaded_at once (the
// trigger of Step 1 stores now() and refuses a second stamp). Only the view's columns leave the server.
// A cost record (EZD-322 D1) is refused without See company costs before any write.
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  SOURCE_CONTENT_TYPES,
  SOURCE_FILE_KINDS,
  SOURCE_MAX_BYTES,
  type SourceFileKind,
} from '../../lib/storage/source-file-kinds';
import type { SignedUpload } from '../../lib/storage/upload';
import { kindTakes } from '../../lib/imports/upload-files';
import { dxfTooLarge, type DxfLimits } from '../../lib/defaults/dxf-limits';
import { readTenantDxfLimits } from '../defaults/defaults';
import {
  readCalibration,
  scaleCalibrationSchema,
  type ScaleCalibration,
} from '../../lib/imports/scale-calibration';
import { can, loadPermissionContext } from '../permissions';
import {
  createSignedUpload,
  signedDownloadUrl,
  statObject,
  StorageError,
  type DbClient,
} from './objects';

// Supplier files and order reports are cost files (Q-0269 (b)); their starts need See company costs (EZD-322).
export const COST_FILE_KINDS: readonly SourceFileKind[] = ['supplier_pdf', 'order_report'];

export type SourceFileView = {
  id: string;
  projectId: string;
  kind: SourceFileKind;
  storagePath: string;
  originalName: string;
  contentType: string;
  sizeBytes: number;
  uploadedBy: string | null;
  uploadedAt: string | null;
  createdAt: string;
};

export type StartSourceFileInput = {
  projectId: string;
  kind: SourceFileKind;
  originalName: string;
  contentType: string;
  size: number;
  uploadedBy: string;
  supplierName?: string | null;
  supplierContactEmail?: string | null;
};

const VIEW_COLUMNS =
  'id, project_id, kind, storage_path, original_name, content_type, size_bytes, uploaded_by, uploaded_at, created_at';

type ViewRow = {
  id: string;
  project_id: string;
  kind: string;
  storage_path: string;
  original_name: string;
  content_type: string;
  size_bytes: number;
  uploaded_by: string | null;
  uploaded_at: string | null;
  created_at: string;
};

const CONTENT_TYPE_RE = /^[a-z0-9]+\/[a-z0-9.+-]+$/;
const codePoints = (s: string) => Array.from(s).length;

const startSchema = z
  .object({
    projectId: z.uuid(),
    kind: z.enum(SOURCE_FILE_KINDS),
    originalName: z.string().refine((s) => codePoints(s) >= 1 && codePoints(s) <= 255),
    contentType: z
      .string()
      .trim()
      .toLowerCase()
      .max(127)
      .regex(CONTENT_TYPE_RE)
      .refine((v) => (SOURCE_CONTENT_TYPES as readonly string[]).includes(v)),
    size: z.number().int().min(1).max(SOURCE_MAX_BYTES),
    uploadedBy: z.uuid(),
    supplierName: z
      .string()
      .refine((s) => codePoints(s) >= 1 && codePoints(s) <= 255)
      .nullable()
      .optional(),
    supplierContactEmail: z.email().max(320).nullable().optional(),
  })
  // EZD-301 (Q-0517): each kind takes only its own content types (order reports PDF only, field measure files
  // the photo types, Q-0513).
  .refine((v) => kindTakes(v.kind, v.contentType));

// EZD-1702: the DXF content type the sources bucket takes (Q-0513).
export const DXF_CONTENT_TYPE = 'image/vnd.dxf';

/** EZD-1702: a DXF over the company's largest-file limit; `limitMb` is the limit the message names. */
export class DxfTooLargeError extends Error {
  readonly code = 'dxf_too_large';
  constructor(readonly limitMb: number) {
    super('dxf_too_large');
    this.name = 'DxfTooLargeError';
  }
}

export function sourceFilePath(tenantId: string, projectId: string, sourceFileId: string): string {
  return `${tenantId}/${projectId}/${sourceFileId}`;
}

function toView(row: ViewRow): SourceFileView {
  return {
    id: row.id,
    projectId: row.project_id,
    kind: row.kind as SourceFileKind,
    storagePath: row.storage_path,
    originalName: row.original_name,
    contentType: row.content_type,
    sizeBytes: row.size_bytes,
    uploadedBy: row.uploaded_by,
    uploadedAt: row.uploaded_at,
    createdAt: row.created_at,
  };
}

// EZD-322 D2: the caller's own switch, read live through current_permissions on the caller's client. A missing
// context or a missing key is permission_denied; a failed read is storage_unavailable (no table call either way).
export async function requireSeeCompanyCosts(client: DbClient, appUserId: string): Promise<void> {
  let ctx: Awaited<ReturnType<typeof loadPermissionContext>>;
  try {
    ctx = await loadPermissionContext(client, appUserId);
  } catch {
    throw new StorageError('storage_unavailable');
  }
  if (!can(ctx, 'see_company_costs')) throw new StorageError('permission_denied');
}

export async function startSourceFileUpload(
  client: DbClient,
  input: StartSourceFileInput,
): Promise<{ sourceFile: SourceFileView; upload: SignedUpload }> {
  const parsed = startSchema.safeParse(input);
  if (!parsed.success) throw new StorageError('invalid_input');
  const v = parsed.data;

  const isCostRecord =
    COST_FILE_KINDS.includes(v.kind) ||
    (v.supplierName !== undefined && v.supplierName !== null) ||
    (v.supplierContactEmail !== undefined && v.supplierContactEmail !== null);
  if (isCostRecord) await requireSeeCompanyCosts(client, v.uploadedBy);

  const project = await client
    .from('project')
    .select('id, tenant_id')
    .eq('id', v.projectId)
    .maybeSingle();
  if (project.error) throw new StorageError('storage_unavailable', { cause: project.error });
  if (!project.data) throw new StorageError('project_not_found');

  // EZD-1702 (AC-EZD-1702-1): a DXF larger than the company's Defaults limit is refused before the row is written,
  // so nothing is stored and no upload is signed.
  if (v.contentType === DXF_CONTENT_TYPE) {
    let limits: DxfLimits;
    try {
      limits = await readTenantDxfLimits(client, project.data.tenant_id);
    } catch (e) {
      throw new StorageError('storage_unavailable', { cause: e });
    }
    if (dxfTooLarge(v.size, limits)) throw new DxfTooLargeError(limits.maxMb);
  }

  const id = randomUUID();
  const path = sourceFilePath(project.data.tenant_id, v.projectId, id);
  const inserted = await client
    .from('source_file')
    .insert({
      id,
      tenant_id: project.data.tenant_id,
      project_id: v.projectId,
      kind: v.kind,
      storage_path: path,
      original_name: v.originalName,
      content_type: v.contentType,
      size_bytes: v.size,
      uploaded_by: v.uploadedBy,
      supplier_name: v.supplierName ?? null,
      supplier_contact_email: v.supplierContactEmail ?? null,
    })
    .select(VIEW_COLUMNS)
    .single();
  if (inserted.error) {
    if (inserted.error.code === '42501') throw new StorageError('upload_refused');
    if (inserted.error.code === '23514') throw new StorageError('invalid_input');
    throw new StorageError('storage_unavailable');
  }

  const upload = await createSignedUpload(client, { bucket: 'sources', path });
  return { sourceFile: toView(inserted.data), upload };
}

export async function completeSourceFileUpload(
  client: DbClient,
  sourceFileId: string,
): Promise<SourceFileView> {
  if (!z.uuid().safeParse(sourceFileId).success) throw new StorageError('invalid_input');

  const found = await client
    .from('source_file')
    .select(VIEW_COLUMNS)
    .eq('id', sourceFileId)
    .maybeSingle();
  if (found.error) throw new StorageError('storage_unavailable', { cause: found.error });
  if (!found.data) throw new StorageError('source_file_not_found');
  const row = toView(found.data);
  if (row.uploadedAt !== null) return row;

  const stat = await statObject(client, { bucket: 'sources', path: row.storagePath });
  if (stat === null) throw new StorageError('upload_missing');
  if (stat.size !== row.sizeBytes) throw new StorageError('upload_size_mismatch');

  const updated = await client
    .from('source_file')
    .update({ uploaded_at: new Date().toISOString() })
    .eq('id', sourceFileId)
    .is('uploaded_at', null)
    .select(VIEW_COLUMNS)
    .single();
  if (updated.error) {
    // No row under .single() (PGRST116): a concurrent complete stamped it first. Re-read the row by id and
    // return it when uploaded_at is set (Decided completeSourceFileUpload).
    if (updated.error.code !== 'PGRST116') {
      throw new StorageError('storage_unavailable', { cause: updated.error });
    }
    const again = await client
      .from('source_file')
      .select(VIEW_COLUMNS)
      .eq('id', sourceFileId)
      .maybeSingle();
    if (again.error || !again.data) throw new StorageError('storage_unavailable');
    // A still-pending re-read means the update policy refused the caller (EZD-320).
    if (again.data.uploaded_at === null) throw new StorageError('upload_refused');
    return toView(again.data);
  }
  return toView(updated.data);
}

// EZD-234 Build (Q-0704 03-data-model row 3 "File references are checked on save"): the rows of `ids` the caller's
// client can read, keyed by lower-case id, in reads of at most READ_CHUNK ids. A row it cannot read is absent.
export type StoredFileRef = { projectId: string; kind: string; uploaded: boolean };
const READ_CHUNK = 100;

export async function readSourceFileRefs(
  client: DbClient,
  ids: readonly string[],
): Promise<Map<string, StoredFileRef>> {
  const files = new Map<string, StoredFileRef>();
  for (let i = 0; i < ids.length; i += READ_CHUNK) {
    const { data, error } = await client
      .from('source_file')
      .select('id, project_id, kind, uploaded_at')
      .in('id', ids.slice(i, i + READ_CHUNK));
    if (error) throw error;
    for (const row of data)
      files.set(row.id.toLowerCase(), {
        projectId: row.project_id,
        kind: row.kind,
        uploaded: row.uploaded_at !== null,
      });
  }
  return files;
}

// EZD-302: the import job's read of its project's files. It runs with the secret key, so the tenant and project
// filters stand in for RLS; a file of another tenant or project is absent.
export type JobSourceFile = { id: string; kind: string; storagePath: string; uploaded: boolean };

export async function readJobSourceFiles(
  client: DbClient,
  scope: { tenantId: string; projectId: string },
  ids: readonly string[],
): Promise<JobSourceFile[]> {
  const out: JobSourceFile[] = [];
  for (let i = 0; i < ids.length; i += READ_CHUNK) {
    const { data, error } = await client
      .from('source_file')
      .select('id, kind, storage_path, uploaded_at')
      .eq('tenant_id', scope.tenantId)
      .eq('project_id', scope.projectId)
      .in('id', ids.slice(i, i + READ_CHUNK));
    if (error) throw error;
    for (const row of data)
      out.push({
        id: row.id,
        kind: row.kind,
        storagePath: row.storage_path,
        uploaded: row.uploaded_at !== null,
      });
  }
  return out;
}

// EZD-305: the import job's read of a PDF's stored scale (EZD-304), filtered by the job's tenant and project (the job
// runs with the secret key). A missing file or a value that is not a calibration reads as no scale (Q-0203).
export async function readJobPdfCalibration(
  client: DbClient,
  scope: { tenantId: string; projectId: string },
  sourceFileId: string,
): Promise<ScaleCalibration | null> {
  const { data, error } = await client
    .from('source_file')
    .select('scale_calibration')
    .eq('tenant_id', scope.tenantId)
    .eq('project_id', scope.projectId)
    .eq('id', sourceFileId)
    .maybeSingle();
  if (error) throw error;
  return data ? readCalibration(data.scale_calibration) : null;
}

// EZD-307: Import review's read of its import's files, through the caller's client so RLS decides what is visible
// (a file of another company or an unlisted project is absent). Keyed by lower-case id.
export type ReviewSourceFile = { name: string; kind: string; storagePath: string; uploaded: boolean };

export async function readReviewSourceFiles(
  client: DbClient,
  projectId: string,
  ids: readonly string[],
): Promise<Map<string, ReviewSourceFile>> {
  const out = new Map<string, ReviewSourceFile>();
  for (let i = 0; i < ids.length; i += READ_CHUNK) {
    const { data, error } = await client
      .from('source_file')
      .select('id, kind, original_name, storage_path, uploaded_at')
      .eq('project_id', projectId)
      .in('id', ids.slice(i, i + READ_CHUNK));
    if (error) throw error;
    for (const row of data)
      out.set(row.id.toLowerCase(), {
        name: row.original_name,
        kind: row.kind,
        storagePath: row.storage_path,
        uploaded: row.uploaded_at !== null,
      });
  }
  return out;
}

// EZD-220 (Q-0704 03-data-model row 3 "Downloads are signed from the row's own storage_path, never from a path in model
// data"; 10-permissions Q-0704 "Reading pins, photos and notes needs only seeing the project"; AC-EZD-220-2, -6): a
// short-lived link to one uploaded photo, read through the caller's client so RLS decides (another company's file or
// an unlisted project is not found). Only kind `photo` is served here, so this read never opens a cost file.
export async function signPhotoLink(client: DbClient, sourceFileId: string): Promise<string> {
  if (!z.uuid().safeParse(sourceFileId).success) throw new StorageError('source_file_not_found');
  const { data, error } = await client
    .from('source_file')
    .select('kind, storage_path, uploaded_at')
    .eq('id', sourceFileId)
    .maybeSingle();
  if (error) throw new StorageError('storage_unavailable', { cause: error });
  if (!data || data.kind !== 'photo' || data.uploaded_at === null) {
    throw new StorageError('source_file_not_found');
  }
  return signedDownloadUrl(client, { bucket: 'sources', path: data.storage_path });
}

// EZD-304 (S01 PDF: scale calibration "After upload, PDF only ... Stored in source_file.scale_calibration"; Q-0203
// "the scale can be added later"): the scale of one uploaded PDF (kind pdf; a supplier PDF is a cost file and is not
// traced, vault/build/assumptions.md EZD-304), through the caller's client so RLS decides (another company's file or
// an unlisted project is not found). The value is checked before any write; the original itself never changes.
// EZD-3073 (2.5D build spec "Starting a model" item 2; AC-EZD-3073-2, -4): a plan image (kind plan_image, a scanned
// floor plan as JPEG or PNG) is scaled and listed as a plan PDF is, its points in image pixels; `kind` tells the
// editor which one to open. Same table, bucket and policies, so another company's image is not found.
export const UNDERLAY_KINDS = ['pdf', 'plan_image'] as const;
export type UnderlayKind = (typeof UNDERLAY_KINDS)[number];
const isUnderlayKind = (kind: string): kind is UnderlayKind =>
  (UNDERLAY_KINDS as readonly string[]).includes(kind);

export type PdfScaleView = {
  id: string;
  projectId: string;
  kind: UnderlayKind;
  originalName: string;
  scaleCalibration: ScaleCalibration | null;
  uploadedAt: string;
};

const PDF_SCALE_COLUMNS = 'id, project_id, kind, original_name, scale_calibration, uploaded_at';

type PdfScaleRow = {
  id: string;
  project_id: string;
  kind: string;
  original_name: string;
  scale_calibration: unknown;
  uploaded_at: string | null;
};

function toPdfScaleView(row: PdfScaleRow): PdfScaleView {
  return {
    id: row.id,
    projectId: row.project_id,
    kind: row.kind as UnderlayKind,
    originalName: row.original_name,
    scaleCalibration: readCalibration(row.scale_calibration),
    uploadedAt: row.uploaded_at as string,
  };
}

async function findPdf(
  client: DbClient,
  sourceFileId: string,
): Promise<PdfScaleRow & { storage_path: string }> {
  if (!z.uuid().safeParse(sourceFileId).success) throw new StorageError('source_file_not_found');
  const { data, error } = await client
    .from('source_file')
    .select(`${PDF_SCALE_COLUMNS}, storage_path`)
    .eq('id', sourceFileId)
    .maybeSingle();
  if (error) throw new StorageError('storage_unavailable', { cause: error });
  if (!data || !isUnderlayKind(data.kind) || data.uploaded_at === null) {
    throw new StorageError('source_file_not_found');
  }
  return data;
}

export async function setPdfScale(
  client: DbClient,
  sourceFileId: string,
  calibration: unknown,
): Promise<PdfScaleView> {
  const parsed = scaleCalibrationSchema.safeParse(calibration);
  if (!parsed.success) throw new StorageError('invalid_input');
  await findPdf(client, sourceFileId);
  const { data, error } = await client
    .from('source_file')
    .update({ scale_calibration: parsed.data })
    .eq('id', sourceFileId)
    .select(PDF_SCALE_COLUMNS)
    .maybeSingle();
  if (error) throw new StorageError('storage_unavailable', { cause: error });
  // No row back: the update policy refused the caller.
  if (!data) throw new StorageError('source_file_not_found');
  return toPdfScaleView(data);
}

/** The PDF's scale and a short-lived link to its original, for the set-scale step and the plan underlay. */
export async function readPdfScale(
  client: DbClient,
  sourceFileId: string,
): Promise<PdfScaleView & { url: string }> {
  const row = await findPdf(client, sourceFileId);
  const url = await signedDownloadUrl(client, { bucket: 'sources', path: row.storage_path });
  return { ...toPdfScaleView(row), url };
}

// EZD-3154 (AC-EZD-3154-3): Drawn to scale only for plan images whose scale is set, read through the caller's client
// so RLS hides another company's files (a hidden file has no scale).
/** Whether every one of these files of the project has a stored scale. */
export async function allHaveScale(
  client: DbClient,
  projectId: string,
  sourceFileIds: readonly string[],
): Promise<boolean> {
  if (sourceFileIds.length === 0) return true;
  const { data, error } = await client
    .from('source_file')
    .select('id, scale_calibration')
    .eq('project_id', projectId)
    .in('id', [...sourceFileIds]);
  if (error) throw error;
  const scaled = new Set(
    data.filter((r) => readCalibration(r.scale_calibration) !== null).map((r) => r.id.toLowerCase()),
  );
  return sourceFileIds.every((id) => scaled.has(id.toLowerCase()));
}

/**
 * The project's uploaded PDFs (kind pdf) and plan images (kind plan_image, EZD-3073), newest first; the plan underlay
 * is the newest (assumptions EZD-304).
 */
export async function listProjectPdfs(
  client: DbClient,
  projectId: string,
): Promise<PdfScaleView[]> {
  if (!z.uuid().safeParse(projectId).success) throw new StorageError('project_not_found');
  const { data, error } = await client
    .from('source_file')
    .select(PDF_SCALE_COLUMNS)
    .eq('project_id', projectId)
    .in('kind', [...UNDERLAY_KINDS])
    .not('uploaded_at', 'is', null)
    .order('uploaded_at', { ascending: false })
    .order('id', { ascending: true })
    .limit(READ_CHUNK);
  if (error) throw new StorageError('storage_unavailable', { cause: error });
  return data.map(toPdfScaleView);
}

// EZD-901a: the id of a completed upload of this kind and file name in the project, read through the caller's
// client (RLS applies), or null. The benchmark project's reference DXF is attached once (references/benchmark-reference.ts).
export async function findUploadedSourceFile(
  client: DbClient,
  input: { projectId: string; kind: SourceFileKind; originalName: string },
): Promise<string | null> {
  const { data, error } = await client
    .from('source_file')
    .select('id')
    .eq('project_id', input.projectId)
    .eq('kind', input.kind)
    .eq('original_name', input.originalName)
    .not('uploaded_at', 'is', null)
    .limit(1)
    .maybeSingle();
  if (error) throw new StorageError('storage_unavailable', { cause: error });
  return data?.id ?? null;
}

// EZD-914 (S12 Data shown "Supplier files: name, type, received date, supplier name ..."; File row; Q-0323 "EZD-132 keeps
// See company costs on supplier files and order reports"; EZD-322): the Supplier files panel's list. Supplier files are
// cost files, so the caller's own See company costs switch is checked live before any read (table policies check only
// tenant and project, Q-0323). Read through the caller's client, so RLS decides the project (another company's or an
// unlisted project's files are absent). A supplier file is a supplier PDF or order report, or any upload that carries
// a supplier name (the panel sends one with every file, vault/build/assumptions.md EZD-914). Only finished uploads.
export type SupplierFileView = {
  id: string;
  kind: SourceFileKind;
  originalName: string;
  sizeBytes: number;
  supplierName: string | null;
  supplierContactEmail: string | null;
  uploadedAt: string;
  /** EZD-916 (S12 File row "22 lines read"): an order report's confirmed lines (order_line); null for other kinds. */
  linesRead: number | null;
};

export const SUPPLIER_FILE_LIST_LIMIT = 100;

export async function listSupplierFiles(
  client: DbClient,
  appUserId: string,
  projectId: string,
): Promise<SupplierFileView[]> {
  if (!z.uuid().safeParse(projectId).success) throw new StorageError('project_not_found');
  await requireSeeCompanyCosts(client, appUserId);
  const { data, error } = await client
    .from('source_file')
    .select('id, kind, original_name, size_bytes, supplier_name, supplier_contact_email, uploaded_at')
    .eq('project_id', projectId)
    .not('uploaded_at', 'is', null)
    .or('kind.in.(supplier_pdf,order_report),supplier_name.not.is.null')
    .order('uploaded_at', { ascending: false })
    .order('id', { ascending: true })
    .limit(SUPPLIER_FILE_LIST_LIMIT);
  if (error) throw new StorageError('storage_unavailable', { cause: error });
  const reports = data.filter((row) => row.kind === 'order_report').map((row) => row.id);
  const lines = new Map<string, number>(reports.map((id) => [id, 0]));
  if (reports.length > 0) {
    const read = await client
      .from('order_line')
      .select('source_file_id')
      .eq('project_id', projectId)
      .in('source_file_id', reports);
    if (read.error) throw new StorageError('storage_unavailable', { cause: read.error });
    for (const r of read.data) lines.set(r.source_file_id, (lines.get(r.source_file_id) ?? 0) + 1);
  }
  return data.map((row) => ({
    id: row.id,
    kind: row.kind as SourceFileKind,
    originalName: row.original_name,
    sizeBytes: row.size_bytes,
    supplierName: row.supplier_name,
    supplierContactEmail: row.supplier_contact_email,
    uploadedAt: row.uploaded_at as string,
    linesRead: lines.get(row.id) ?? null,
  }));
}

// EZD-606 (S06 Existing panel "panel label photo ... read from directory photo"): a panel photo the panel read may
// send, read through the caller's client (RLS): a finished panel_photo upload of the project. Null otherwise (no
// row, another project, another kind, an unfinished upload).
export type PanelPhotoFile = { storagePath: string; contentType: string };

export async function readPanelPhotoFile(
  client: DbClient,
  projectId: string,
  sourceFileId: string,
): Promise<PanelPhotoFile | null> {
  const { data, error } = await client
    .from('source_file')
    .select('project_id, kind, storage_path, content_type, uploaded_at')
    .eq('id', sourceFileId)
    .maybeSingle();
  if (error) throw new StorageError('storage_unavailable', { cause: error });
  if (
    data === null ||
    data.project_id.toLowerCase() !== projectId.toLowerCase() ||
    data.kind !== 'panel_photo' ||
    data.uploaded_at === null
  )
    return null;
  return { storagePath: data.storage_path, contentType: data.content_type };
}

export type SupplierFileOpen = {
  id: string;
  kind: 'image' | 'supplier_pdf';
  // Views in the file (Settled "Views in file"): one for an image; null for a supplier PDF, whose pages the browser
  // counts when it opens the file (one view per page).
  views: number | null;
  // A short-lived link to the image or the PDF.
  url: string;
};

// EZD-917 (S12 Controls File row "Click opens the file: image in the rendering card"; vault/build/assumptions/EZD-917.md
// Settled "Views in file"): the supplier file the Supplier markup rendering card opens.
/**
 * The supplier file the rendering card opens: a finished supplier image or supplier PDF of the project. Supplier files
 * are cost files, so this needs See company costs (StorageError permission_denied); null when the file is not found.
 */
export async function openSupplierFile(
  client: DbClient,
  appUserId: string,
  projectId: string,
  sourceFileId: string,
): Promise<SupplierFileOpen | null> {
  if (!z.uuid().safeParse(sourceFileId).success) return null;
  await requireSeeCompanyCosts(client, appUserId);
  const { data, error } = await client
    .from('source_file')
    .select('id, project_id, kind, storage_path, supplier_name, uploaded_at')
    .eq('id', sourceFileId)
    .eq('project_id', projectId)
    .maybeSingle();
  if (error) throw new StorageError('storage_unavailable', { cause: error });
  if (data === null || data.uploaded_at === null) return null;
  const kind =
    data.kind === 'image' && data.supplier_name !== null
      ? 'image'
      : data.kind === 'supplier_pdf'
        ? 'supplier_pdf'
        : null;
  if (kind === null) return null;
  const url = await signedDownloadUrl(client, { bucket: 'sources', path: data.storage_path });
  return { id: data.id, kind, views: kind === 'image' ? 1 : null, url };
}

// EZD-918 (S12 Controls Tool: Read codes; vault/build/assumptions/EZD-918.md "Read codes on a supplier PDF"): the
// supplier image a Read codes job reads. Read through the member's client (RLS); the caller has checked See company
// costs. Null when the file is not a finished supplier image of the project.
export async function readSupplierImageFile(
  client: DbClient,
  projectId: string,
  sourceFileId: string,
): Promise<{ id: string; storagePath: string } | null> {
  if (!z.uuid().safeParse(sourceFileId).success) return null;
  const { data, error } = await client
    .from('source_file')
    .select('id, kind, storage_path, supplier_name, uploaded_at')
    .eq('id', sourceFileId)
    .eq('project_id', projectId)
    .maybeSingle();
  if (error) throw new StorageError('storage_unavailable', { cause: error });
  if (data === null || data.uploaded_at === null || data.kind !== 'image' || data.supplier_name === null) return null;
  return { id: data.id, storagePath: data.storage_path };
}

// EZD-919 (S12 Controls Keep plan, flag to supplier; vault/build/assumptions/EZD-919.md Settled "Keep plan, flag to
// supplier"): whether a supplier file has a supplier email, so Flag can say "Add the supplier's email to flag this."
// Read through the member's client (RLS).
export async function supplierFileHasEmail(
  client: DbClient,
  projectId: string,
  sourceFileId: string,
): Promise<boolean> {
  const { data, error } = await client
    .from('source_file')
    .select('supplier_contact_email')
    .eq('id', sourceFileId)
    .eq('project_id', projectId)
    .maybeSingle();
  if (error) throw new StorageError('storage_unavailable', { cause: error });
  return (data?.supplier_contact_email ?? '').trim() !== '';
}

// EZD-1106 (S08 Data shown "site photos (source_file, type photo) with date and usage"; vault/build/assumptions/
// EZD-1106.md Settled "Which photos are listed"): the project's uploaded site photos, newest first, read through the
// caller's client (RLS decides the project).
export type SitePhotoFile = { id: string; originalName: string; createdAt: string };

export async function listSitePhotoFiles(client: DbClient, projectId: string): Promise<SitePhotoFile[]> {
  const { data, error } = await client
    .from('source_file')
    .select('id, original_name, created_at')
    .eq('project_id', projectId)
    .eq('kind', 'photo')
    .not('uploaded_at', 'is', null)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false });
  if (error) throw new StorageError('storage_unavailable', { cause: error });
  return data.map((r) => ({ id: r.id, originalName: r.original_name, createdAt: r.created_at }));
}
