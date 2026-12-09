// EZD-1106 (S08 Data shown "Saved camera views (camera_view) with thumbnails; current 3D camera; site photos
// (source_file, type photo) with date and usage"; S08 Controls "Site photo drop zone / browse"; vault/build/assumptions/
// EZD-1106.md Settled "HEIC display copy", "Which photos are listed"): what the angle panel reads and sends. The saved
// views come from the camera-views route (EZD-1006), so the panel needs no 3D scene; the photos from the site-photos
// route. An upload: the photo's JPEG is made in the worker first (a photo the browser cannot read is refused before any
// row is written), then the route starts the original's source_file, both files go up through their signed uploads,
// and the route completes it (the display copy's job is queued).
import { uploadFile, type SignedUpload } from '../../lib/storage/upload';
import type { SavedView } from '../scene-3d/saved-views';
import {
  SITE_PHOTO_MAX_FILE_BYTES,
  sitePhotoContentType,
  sitePhotoKind,
  type SitePhotoJob,
  type SitePhotoJobResult,
  type SitePhotoKind,
} from '../../workers/site-photo-rules';

export type SitePhotoRow = {
  id: string;
  name: string;
  createdAt: string;
  usedAsBefore: boolean;
  displayUrl: string | null;
};

export type SitePhotos = { photos: SitePhotoRow[]; canUpload: boolean };

const json = async <T>(res: Response): Promise<T> => {
  if (!res.ok) throw new Error(`http_${res.status}`);
  return (await res.json()) as T;
};

export async function readViews(
  projectId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SavedView[]> {
  const res = await fetchImpl(`/api/projects/${encodeURIComponent(projectId)}/camera-views`, {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  return (await json<{ views: SavedView[] }>(res)).views;
}

export async function readSitePhotos(
  projectId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SitePhotos> {
  const res = await fetchImpl(`/api/projects/${encodeURIComponent(projectId)}/site-photos`, {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  return json<SitePhotos>(res);
}

/** type: not a JPG or HEIC photo (or too large); failed: anything else. */
export class SitePhotoUploadError extends Error {
  constructor(readonly code: 'type' | 'failed') {
    super(code);
    this.name = 'SitePhotoUploadError';
  }
}

export type PhotoPreparer = (job: SitePhotoJob) => Promise<SitePhotoJobResult>;

/** The worker's JPEG, one photo at a time; the worker is dropped after each. */
export const workerPreparer: PhotoPreparer = (job) =>
  new Promise((resolve) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('../../workers/site-photo.worker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      resolve({ ok: false });
      return;
    }
    const done = (r: SitePhotoJobResult) => {
      worker.terminate();
      resolve(r);
    };
    worker.onmessage = (e: MessageEvent<SitePhotoJobResult>) => done(e.data);
    worker.onerror = () => done({ ok: false });
    worker.onmessageerror = () => done({ ok: false });
    worker.postMessage(job);
  });

const post = (body: unknown): RequestInit => ({
  method: 'POST',
  credentials: 'same-origin',
  cache: 'no-store',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export async function uploadSitePhoto(o: {
  projectId: string;
  file: Blob & { name: string };
  prepare?: PhotoPreparer;
  fetchImpl?: typeof fetch;
  retryDelaysMs?: readonly number[];
  onProgress?: (fraction: number) => void;
}): Promise<{ id: string; jpeg: Blob }> {
  const fetchImpl = o.fetchImpl ?? fetch;
  const head = new Uint8Array(await o.file.slice(0, 16).arrayBuffer());
  const kind: SitePhotoKind | null = sitePhotoKind(head);
  if (kind === null || o.file.size > SITE_PHOTO_MAX_FILE_BYTES)
    throw new SitePhotoUploadError('type');
  const made = await (o.prepare ?? workerPreparer)({ file: o.file, kind });
  if (!made.ok) throw new SitePhotoUploadError('type');
  const base = `/api/projects/${encodeURIComponent(o.projectId)}/site-photos`;
  const contentType = sitePhotoContentType(kind);
  try {
    const started = await fetchImpl(
      base,
      post({ step: 'start', originalName: o.file.name, contentType, size: o.file.size }),
    );
    const body = await json<{
      sourceFile: { id: string };
      upload: SignedUpload;
      displayUpload: SignedUpload;
    }>(started);
    const total = o.file.size + made.jpeg.size;
    let sentOriginal = 0;
    const retry = o.retryDelaysMs !== undefined ? { retryDelaysMs: o.retryDelaysMs } : {};
    await uploadFile(body.upload, o.file, {
      contentType,
      fetchImpl,
      ...retry,
      onProgress: (sent) => {
        sentOriginal = sent;
        o.onProgress?.(sent / total);
      },
    });
    await uploadFile(body.displayUpload, made.jpeg, {
      contentType: 'image/jpeg',
      fetchImpl,
      ...retry,
      onProgress: (sent) => o.onProgress?.((sentOriginal + sent) / total),
    });
    await json(await fetchImpl(base, post({ step: 'complete', sourceFileId: body.sourceFile.id })));
    return { id: body.sourceFile.id, jpeg: made.jpeg };
  } catch {
    throw new SitePhotoUploadError('failed');
  }
}

/**
 * EZD-1117 (board S08 "Allowance left $42.50 · auto-refills", status bar "$42.50 allowance"): the company's render
 * allowance balance from the tiers route; null when it is not sent (no See company costs) or no allowance is set.
 */
export async function readAllowanceLeft(
  projectId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<number | null> {
  const res = await fetchImpl(`/api/projects/${encodeURIComponent(projectId)}/renders`, {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  const body = await json<{ allowanceLeftUsd?: number | null }>(res);
  return typeof body.allowanceLeftUsd === 'number' ? body.allowanceLeftUsd : null;
}
