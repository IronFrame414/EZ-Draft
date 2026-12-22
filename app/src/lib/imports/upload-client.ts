// EZD-301 (S01 Continue to review; 08 Imports "Originals are always stored unchanged"): sends each file of the
// Upload step to a project and starts the import. Per file: the app starts the source_file row and signs the
// upload, the browser sends the original bytes straight to Storage (uploadFile, EZD-132), and the app checks the
// object and stamps the row. Then import.started. Files already sent are recorded in `done`, so a retry after a
// failure sends only the rest. Browser only (fetch with the session cookie).
// EZD-306 (S01 DXF: conversion choice "After upload, DXF only"): once the files are sent, each DXF drawing (kind
// dxf) gets the conversion choice: its layers are read on the server and chooseLayers asks the user. The layers it
// answers go with the import (dxfLayers); an empty answer, or no chooseLayers, keeps the drawing as reference only.
// EZD-304 (S01 PDF: scale calibration "After upload, PDF only"; Q-0203 never blocks): once the files are sent, each
// PDF (kind pdf) gets the set-scale step through setScale, from its local bytes. Whatever it answers, or a failure,
// the import goes on; the scale can be set later.
// EZD-3073 (2.5D build spec "Starting a model" item 2; AC-EZD-3073-2): a plan image (kind plan_image) gets the same
// set-scale step; nothing is imported from it (the import reads no plan image).
// EZD-921 (R31; vault/build/assumptions/EZD-921.md Settled "Where the letter is typed"): chooseLayers also answers the
// drawing's architect revision letter, converted or reference only; the letters go with the import (dxfRevLabels).
// EZD-3155 (AC-EZD-3155-2): an import start refused for no AI key (409 ai_key_not_set) is ImportUploadError
// ai_key_not_set, so the dialog shows the no-key message and the uploaded files stay (the underlay still shows).
import { dxfTooLargeLimit } from '../defaults/dxf-limits';
import { uploadFile, type SignedUpload } from '../storage/upload';
import type { DxfLayerChoice } from './dxf-layers';

/** EZD-921: the conversion choice of one DXF drawing: layers to convert ([] = reference only) and its letter. */
export type DxfImportChoice = { layers: DxfLayerChoice[]; revLabel: string };
import type { UploadItem } from './upload-files';

export type UploadFailure =
  | 'not_authorized'
  | 'upload_failed'
  | 'layers_failed'
  | 'import_failed'
  // EZD-1702: a DXF over the company's largest-file limit (limit: the limit in MB) or entity limit (entities, limit).
  | 'dxf_too_large'
  | 'dxf_too_many_entities'
  // EZD-3155: a layout read was asked for and no AI key is set for it (nothing was started).
  | 'ai_key_not_set';

export class ImportUploadError extends Error {
  readonly code: UploadFailure;
  readonly fileName: string | null;
  readonly limit: number | null;
  readonly entities: number | null;

  constructor(
    code: UploadFailure,
    fileName: string | null,
    limit: number | null = null,
    entities: number | null = null,
  ) {
    super(code);
    this.name = 'ImportUploadError';
    this.code = code;
    this.fileName = fileName;
    this.limit = limit;
    this.entities = entities;
  }
}

export type UploadRunOptions = {
  // Upload-step item id -> source_file id of the files already sent.
  done: Map<string, string>;
  onFile?: (index: number, total: number) => void;
  fetchImpl?: typeof fetch;
  retryDelaysMs?: readonly number[];
  // EZD-307: called once the import has started, with the queued detection job (null when none was queued).
  onStarted?: (jobId: string | null) => void;
  // EZD-306: asks the conversion choice of one DXF drawing; answers the layers to convert ([] = reference only)
  // and (EZD-921) the architect's revision letter.
  chooseLayers?: (file: { name: string; layers: string[] }) => Promise<DxfImportChoice>;
  // EZD-304: the set-scale step of one PDF; its answer never stops the import.
  setScale?: (file: {
    name: string;
    sourceFileId: string;
    source: Blob;
    /** EZD-3073: a plan image is scaled as a plan PDF is. */
    kind: 'pdf' | 'plan_image';
  }) => Promise<unknown>;
};

/** EZD-307 (S02 Entry points): Import review of one import. */
export const importReviewPath = (projectId: string, jobId: string): string =>
  `/projects/${projectId}/import/${jobId}`;

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  credentials: 'same-origin',
  body: JSON.stringify(body),
});

export async function uploadAndStartImport(
  projectId: string,
  items: readonly UploadItem<Blob>[],
  opts: UploadRunOptions,
): Promise<string[]> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  for (const [index, item] of items.entries()) {
    if (opts.done.has(item.id)) continue;
    opts.onFile?.(index, items.length);
    const failed = (code: UploadFailure = 'upload_failed') =>
      new ImportUploadError(code, item.name);
    let started: Response;
    try {
      started = await fetchImpl(
        `/api/projects/${projectId}/source-files`,
        json({
          kind: item.kind,
          originalName: item.name,
          contentType: item.contentType,
          size: item.size,
        }),
      );
    } catch {
      throw failed();
    }
    if (started.status === 403) throw failed('not_authorized');
    if (started.status !== 201) {
      // EZD-1702: a DXF over the company's largest-file limit, refused before anything is stored.
      const limit = await dxfTooLargeLimit(started);
      if (limit !== null) throw new ImportUploadError('dxf_too_large', item.name, limit);
      throw failed();
    }
    const body = (await started.json()) as { sourceFile: { id: string }; upload: SignedUpload };
    try {
      await uploadFile(body.upload, item.file, {
        contentType: item.contentType,
        fetchImpl,
        ...(opts.retryDelaysMs !== undefined ? { retryDelaysMs: opts.retryDelaysMs } : {}),
      });
      const completed = await fetchImpl(`/api/source-files/${body.sourceFile.id}/complete`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      if (completed.status !== 200) throw failed();
    } catch {
      throw failed();
    }
    opts.done.set(item.id, body.sourceFile.id);
  }
  const sourceFileIds = items.map((i) => opts.done.get(i.id) as string);
  for (const item of items) {
    if ((item.kind !== 'pdf' && item.kind !== 'plan_image') || !opts.setScale) continue;
    const sourceFileId = opts.done.get(item.id) as string;
    await opts
      .setScale({ name: item.name, sourceFileId, source: item.file, kind: item.kind })
      .catch(() => null);
  }
  const dxfLayers: { sourceFileId: string; layers: DxfLayerChoice[] }[] = [];
  const dxfRevLabels: { sourceFileId: string; revLabel: string }[] = [];
  for (const item of items) {
    if (item.kind !== 'dxf' || !opts.chooseLayers) continue;
    const sourceFileId = opts.done.get(item.id) as string;
    const layers = await readLayers(fetchImpl, projectId, sourceFileId, item.name);
    if (layers.length === 0) continue;
    const chosen = await opts.chooseLayers({ name: item.name, layers });
    if (chosen.layers.length > 0) dxfLayers.push({ sourceFileId, layers: chosen.layers });
    dxfRevLabels.push({ sourceFileId, revLabel: chosen.revLabel });
  }
  let res: Response;
  try {
    res = await fetchImpl(
      `/api/projects/${projectId}/imports`,
      json({
        sourceFileIds,
        ...(dxfLayers.length > 0 ? { dxfLayers } : {}),
        ...(dxfRevLabels.length > 0 ? { dxfRevLabels } : {}),
      }),
    );
  } catch {
    throw new ImportUploadError('import_failed', null);
  }
  if (res.status === 409) {
    const refusal = (await res.json().catch(() => null)) as { error?: { code?: unknown } } | null;
    if (refusal?.error?.code === 'ai_key_not_set') throw new ImportUploadError('ai_key_not_set', null);
  }
  if (res.status !== 202) throw new ImportUploadError('import_failed', null);
  if (opts.onStarted) {
    const body = (await res.json().catch(() => null)) as { jobId?: unknown } | null;
    opts.onStarted(typeof body?.jobId === 'string' ? body.jobId : null);
  }
  return sourceFileIds;
}

async function readLayers(
  fetchImpl: typeof fetch,
  projectId: string,
  sourceFileId: string,
  name: string,
): Promise<string[]> {
  let refusal: ImportUploadError | null = null;
  try {
    const res = await fetchImpl(`/api/projects/${projectId}/source-files/${sourceFileId}/layers`, {
      credentials: 'same-origin',
    });
    if (res.status === 400) {
      // EZD-1702: a drawing over the company's entity limit.
      const body = (await res.json().catch(() => null)) as {
        error?: { code?: unknown; params?: { n?: unknown; limit?: unknown } };
      } | null;
      const p = body?.error?.params;
      if (body?.error?.code === 'too_many_entities' && typeof p?.n === 'number' && typeof p.limit === 'number') {
        refusal = new ImportUploadError('dxf_too_many_entities', name, p.limit, p.n);
      }
    }
    if (res.status !== 200) throw new Error('layers');
    const body = (await res.json()) as { layers?: unknown };
    if (!Array.isArray(body.layers)) throw new Error('layers');
    return body.layers.filter((l): l is string => typeof l === 'string');
  } catch {
    throw refusal ?? new ImportUploadError('layers_failed', name);
  }
}
