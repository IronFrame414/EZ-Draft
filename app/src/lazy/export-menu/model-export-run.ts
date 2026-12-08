// EZD-1014 (08 Exports "3D for EZ Binder | GLB (compressed)", "iPhone AR | USDZ"; vault/build/assumptions/EZD-1014.md
// Settled "Which version and where the files go", "model.exported payload and download"): runModelExport drains the
// outbox, takes a checkpoint as a send does (makeCheckpoint; a member without Edit model cannot make one, so the
// project's newest saved version names the files), builds both files in the browser (`makeFiles`, lazy/exporters),
// refuses a file over 52,428,800 bytes, writes each with its server-signed upload (POST /api/projects/[id]/exports/
// model) and finishes (…/model/complete), which answers both files as 900 s signed downloads. No tick box (Q-0209
// names PDF exports). Kept in the lazy Export menu module, out of the editor's first load (CLAUDE.md rule 11).
import type { ExportDeps, ExportFileLink, ExportRun, ExportSync } from '../../components/shell/export-actions';
import type { CheckpointOutcome } from '../../editor/thumbnail/checkpoint';
import { uploadFile, type SignedUpload } from '../../lib/storage/upload';

async function json<T>(res: Response): Promise<T | null> {
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/** EZD-1014: the largest model file the export stores (the global Storage upload limit, 50 MiB). */
export const MODEL_FILE_MAX_BYTES = 52_428_800;

/** EZD-1014: the two model files the browser builds. */
export type ModelExportFiles = { readonly glb: Uint8Array; readonly usdz: Uint8Array };

export type ModelExportRun = ExportRun | { readonly outcome: 'too_large' };

export type ModelExportSteps = {
  /** Builds both files of the open model (lazy/exporters makeModelFiles). */
  readonly makeFiles: () => Promise<ModelExportFiles>;
  /** Takes the checkpoint (editor/thumbnail/checkpoint makeCheckpoint). */
  readonly checkpoint: () => Promise<CheckpointOutcome>;
  readonly upload?: typeof uploadFile;
};

const MODEL_TYPES = { glb: 'model/gltf-binary', usdz: 'model/vnd.usdz+zip' } as const;

/** EZD-1014: drains the outbox, checkpoints, builds, uploads and finishes the 3D model export; answers its two files. */
export async function runModelExport(
  projectId: string,
  sync: ExportSync | null,
  deps: ExportDeps,
  steps: ModelExportSteps,
): Promise<ModelExportRun> {
  if (sync !== null) {
    await sync.flush();
    const status = sync.getState().status;
    if (status !== 'idle' && status !== 'saved') return { outcome: 'unsaved' };
  }
  const failed = { outcome: 'failed' } as const;
  const base = `/api/projects/${encodeURIComponent(projectId)}/exports/model`;
  const post = (url: string, body: unknown) =>
    deps.fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  try {
    const made = await steps.checkpoint();
    // A failed thumbnail still made the checkpoint; only a refused checkpoint (no Edit model) falls back.
    let versionId: string | null;
    if ('versionId' in made) versionId = made.versionId;
    else if (made.code === 'permission_denied') versionId = null;
    else return failed;
    const files = await steps.makeFiles();
    if (files.glb.byteLength > MODEL_FILE_MAX_BYTES || files.usdz.byteLength > MODEL_FILE_MAX_BYTES)
      return { outcome: 'too_large' };
    const start = await post(base, { versionId });
    if (start.status !== 200) return failed;
    const started = await json<{ versionId?: unknown; uploads?: Record<'glb' | 'usdz', SignedUpload | null> }>(start);
    if (typeof started?.versionId !== 'string' || typeof started.uploads !== 'object' || started.uploads === null)
      return failed;
    const upload = steps.upload ?? uploadFile;
    for (const kind of ['glb', 'usdz'] as const) {
      const signed = started.uploads[kind];
      if (signed === null || signed === undefined) continue;
      await upload(signed, new Blob([files[kind] as Uint8Array<ArrayBuffer>], { type: MODEL_TYPES[kind] }), {
        contentType: MODEL_TYPES[kind],
      });
    }
    const done = await post(`${base}/complete`, { versionId: started.versionId });
    if (done.status === 413) return { outcome: 'too_large' };
    if (done.status !== 200) return failed;
    const links = (await json<{ files?: ExportFileLink[] }>(done))?.files;
    if (!Array.isArray(links) || links.length !== 2) return failed;
    return { outcome: 'done', files: links };
  } catch {
    return failed;
  }
}
