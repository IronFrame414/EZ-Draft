// EZD-1603 (S09 Controls "Product page URL: Paste URL; server fetches page; AI extracts fields. Status line shows
// 'Reading page... done', fields filled count, elapsed time. On block or failure, show error and the fallback chips";
// 11 rule 11 "Push, not poll"; vault/build/assumptions/EZD-1603.md Settled "Live updates for the read job"): the browser
// side of one Add product link read. POST /api/catalog/read-link starts the ai_read job on the open project; its
// progress arrives on the project channel (job.progress); the job is fetched when it finishes, once when the channel is
// ready (a read that finished before the subscription) and after each resync. No timers. Then the read itself is
// fetched from GET /api/catalog/read-link. No zod: the answers are checked by hand.
// EZD-1604: the Paste text and Screenshot reads start at their own routes and are followed the same way.
import type { CatalogRead, CatalogReadOutput } from '../../lib/catalog/catalog-read';
import type { ProjectHandle } from '../../lib/realtime/hub';
import {
  drawerItemOf,
  itemFileProblem,
  type DrawerItem,
  type ItemDetail,
  type ItemEdit,
  type ItemFileKind,
  type ItemFileProblem,
} from '../../lib/catalog/catalog';
import type { SignedUpload, UploadOptions } from '../../lib/storage/upload';
import type { NewCatalogItem } from './add-product-fields';

export type Channel = Pick<ProjectHandle, 'on' | 'onResync' | 'ready'>;

// `failed`: the page could not be read (blocked, refused, too big) or the read could not start or finish.
export type ReadAnswer =
  | { status: 'done'; output: CatalogReadOutput; read: CatalogRead }
  | { status: 'failed'; code: string };

// POST one read start; 202 `{ jobId }` or the route's error code.
async function startRead(
  url: string,
  init: RequestInit,
  fetchFn: typeof fetch,
): Promise<{ jobId: string } | { status: 'failed'; code: string }> {
  let res: Response;
  try {
    res = await fetchFn(url, { method: 'POST', credentials: 'same-origin', ...init });
  } catch {
    return { status: 'failed', code: 'network' };
  }
  const body = (await res.json().catch(() => null)) as { jobId?: unknown; error?: { code?: unknown } } | null;
  if (res.status === 202 && typeof body?.jobId === 'string') return { jobId: body.jobId };
  return { status: 'failed', code: typeof body?.error?.code === 'string' ? body.error.code : 'failed' };
}

export async function startLinkRead(
  projectId: string,
  url: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ jobId: string } | { status: 'failed'; code: string }> {
  return startRead(
    '/api/catalog/read-link',
    { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId, url }) },
    fetchFn,
  );
}

// EZD-1604: the Paste text read. `sourceUrl` is the link kept as source (assumptions EZD-1604 Settled "Keep the URL
// as source"), null when there is none.
export async function startTextRead(
  projectId: string,
  text: string,
  sourceUrl: string | null,
  fetchFn: typeof fetch = fetch,
): Promise<{ jobId: string } | { status: 'failed'; code: string }> {
  return startRead(
    '/api/catalog/read-text',
    { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId, text, sourceUrl }) },
    fetchFn,
  );
}

// EZD-1604: the Screenshot read. `jpeg` is the shrunk photo (editor/assistant/photo-prepare.ts).
export async function startScreenshotRead(
  projectId: string,
  jpeg: Blob,
  sourceUrl: string | null,
  fetchFn: typeof fetch = fetch,
): Promise<{ jobId: string } | { status: 'failed'; code: string }> {
  const form = new FormData();
  form.set('projectId', projectId);
  if (sourceUrl !== null) form.set('sourceUrl', sourceUrl);
  form.set('screenshot', jpeg, 'screenshot.jpg');
  return startRead('/api/catalog/read-screenshot', { body: form }, fetchFn);
}

function outputOf(v: unknown): CatalogReadOutput | null {
  const o = v as Partial<CatalogReadOutput> | null;
  if (o === null || typeof o !== 'object') return null;
  if (typeof o.readId !== 'string' || typeof o.filled !== 'number' || typeof o.elapsedMs !== 'number') return null;
  return { readId: o.readId, filled: o.filled, elapsedMs: o.elapsedMs };
}

/** The finished job's output, null while it runs, or `failed` with the job's error code. */
export async function fetchReadJob(
  jobId: string,
  fetchFn: typeof fetch = fetch,
): Promise<CatalogReadOutput | { failed: string } | null> {
  const res = await fetchFn(`/api/jobs/${encodeURIComponent(jobId)}`, { credentials: 'same-origin' });
  if (!res.ok) return { failed: 'failed' };
  const body = (await res.json().catch(() => null)) as {
    job?: { status?: unknown; error?: unknown; result?: { output?: unknown } | null };
  } | null;
  const status = body?.job?.status;
  if (status === 'failed') return { failed: typeof body?.job?.error === 'string' ? body.job.error : 'failed' };
  if (status !== 'done') return null;
  return outputOf(body?.job?.result?.output) ?? { failed: 'failed' };
}

export async function fetchCatalogRead(readId: string, fetchFn: typeof fetch = fetch): Promise<CatalogRead | null> {
  const res = await fetchFn(`/api/catalog/read-link?id=${encodeURIComponent(readId)}`, {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (!res.ok) return null;
  const body = (await res.json().catch(() => null)) as { read?: CatalogRead } | null;
  const read = body?.read;
  return read && typeof read.id === 'string' && read.fields && typeof read.fields === 'object' ? read : null;
}

/** The card closed: the read row goes. Best effort. */
export async function discardCatalogRead(readId: string, fetchFn: typeof fetch = fetch): Promise<void> {
  await fetchFn(`/api/catalog/read-link?id=${encodeURIComponent(readId)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  }).catch(() => undefined);
}

// EZD-2117 (S09 Controls "Spec sheet PDF is a file upload", "Texture/photo for rendering"; AC-EZD-2117-1, -2): the
// files an item keeps. A chosen file is checked when it is picked (its first bytes and size; the row says why one is
// refused) and sent after the item is saved: the spec sheet straight to Storage with an upload URL the server signs
// (POST then PUT /api/catalog/[id]/spec-sheet), the texture/photo to POST /api/catalog/[id]/texture. The upload code
// loads only when a file is sent.
export type ItemFiles = { specSheet: File | null; texture: File | null };
export type UploadFn = (signed: SignedUpload, file: Blob, opts: UploadOptions) => Promise<unknown>;

const defaultUpload: UploadFn = async (signed, file, opts) => {
  const { uploadFile } = await import('../../lib/storage/upload');
  return uploadFile(signed, file, opts);
};

/** Why a picked file cannot be kept, or null. */
export async function checkItemFile(kind: ItemFileKind, file: Blob): Promise<ItemFileProblem | null> {
  let head: Uint8Array;
  try {
    head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  } catch {
    return 'type';
  }
  return itemFileProblem(kind, file.size, head);
}

async function sendSpecSheet(
  itemId: string,
  file: File,
  fetchFn: typeof fetch,
  upload: UploadFn,
): Promise<ItemDetail | null> {
  const base = `/api/catalog/${encodeURIComponent(itemId)}/spec-sheet`;
  const json = { 'Content-Type': 'application/json' };
  const started = await fetchFn(base, {
    method: 'POST',
    credentials: 'same-origin',
    headers: json,
    body: JSON.stringify({ size: file.size }),
  });
  const body = (await started.json().catch(() => null)) as { upload?: SignedUpload } | null;
  if (started.status !== 200 || !body?.upload) return null;
  await upload(body.upload, file, { contentType: 'application/pdf' });
  const done = await fetchFn(base, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: json,
    body: JSON.stringify({ path: body.upload.path }),
  });
  const answer = (await done.json().catch(() => null)) as { item?: ItemDetail } | null;
  return done.status === 200 && answer?.item ? answer.item : null;
}

async function sendTexture(itemId: string, file: File, fetchFn: typeof fetch): Promise<ItemDetail | null> {
  const form = new FormData();
  form.set('file', file, file.name);
  const res = await fetchFn(`/api/catalog/${encodeURIComponent(itemId)}/texture`, {
    method: 'POST',
    credentials: 'same-origin',
    body: form,
  });
  const answer = (await res.json().catch(() => null)) as { item?: ItemDetail } | null;
  return res.status === 200 && answer?.item ? answer.item : null;
}

/** Sends the chosen files of a saved item: the item as it stands after them (null when none was kept), and which failed. */
export async function saveItemFiles(
  itemId: string,
  files: ItemFiles,
  fetchFn: typeof fetch = fetch,
  upload: UploadFn = defaultUpload,
): Promise<{ item: ItemDetail | null; failed: ItemFileKind[] }> {
  let item: ItemDetail | null = null;
  const failed: ItemFileKind[] = [];
  const steps: [ItemFileKind, File | null, () => Promise<ItemDetail | null>][] = [
    ['specSheet', files.specSheet, () => sendSpecSheet(itemId, files.specSheet!, fetchFn, upload)],
    ['texture', files.texture, () => sendTexture(itemId, files.texture!, fetchFn)],
  ];
  for (const [kind, file, send] of steps) {
    if (file === null) continue;
    const saved = await send().catch(() => null);
    if (saved === null) failed.push(kind);
    else item = saved;
  }
  return { item, failed };
}

// EZD-1606 (S09 Controls "Save to company library", "Add to catalog", "Add and place"): saves the card's item through
// POST /api/catalog; `library` is the Save to company library box (off: this project only). 201 `{ item }`, else the
// route's code. EZD-2117: then the chosen Spec sheet PDF and Texture/photo (saveItemFiles); the item is saved even when
// a file is not kept, and `filesFailed` names those files.
// EZD-1609: `projectId` null saves an item typed by hand on the company catalog page (company library, no read).
export async function saveCatalogItem(
  projectId: string | null,
  library: boolean,
  item: NewCatalogItem,
  fetchFn: typeof fetch = fetch,
  upload: UploadFn = defaultUpload,
): Promise<{ item: DrawerItem; filesFailed?: ItemFileKind[] } | { failed: string }> {
  const { specSheet, texture, ...fields } = item;
  let res: Response;
  try {
    res = await fetchFn('/api/catalog', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId, library, item: fields }),
    });
  } catch {
    return { failed: 'network' };
  }
  const body = (await res.json().catch(() => null)) as { item?: DrawerItem; error?: { code?: unknown } } | null;
  if (res.status !== 201 || !body?.item || typeof body.item.id !== 'string') {
    return { failed: typeof body?.error?.code === 'string' ? body.error.code : 'failed' };
  }
  if (specSheet === null && texture === null) return { item: body.item };
  const files = await saveItemFiles(body.item.id, { specSheet, texture }, fetchFn, upload);
  const saved = files.item === null ? body.item : drawerItemOf(files.item);
  return files.failed.length === 0 ? { item: saved } : { item: saved, filesFailed: files.failed };
}

/** Calls `onAnswer` once when the job ends; returns the unsubscribe. */
export function watchLinkRead(
  channel: Channel,
  jobId: string,
  onAnswer: (answer: ReadAnswer) => void,
  fetchFn: typeof fetch = fetch,
): () => void {
  let settled = false;
  const check = () => {
    if (settled) return;
    fetchReadJob(jobId, fetchFn)
      .then(async (out) => {
        if (out === null || settled) return;
        if ('failed' in out) {
          settled = true;
          onAnswer({ status: 'failed', code: out.failed });
          return;
        }
        const read = await fetchCatalogRead(out.readId, fetchFn);
        if (settled) return;
        settled = true;
        onAnswer(read === null ? { status: 'failed', code: 'failed' } : { status: 'done', output: out, read });
      })
      .catch(() => {
        // A failed fetch is ignored: the next event or resync fetches again.
      });
  };
  const off = channel.on('job.progress', (p) => {
    if (p.jobId === jobId && (p.status === 'done' || p.status === 'failed')) check();
  });
  const offResync = channel.onResync(() => check());
  void channel.ready.then(() => check());
  return () => {
    settled = true;
    off();
    offResync();
  };
}

// EZD-1607 (S09 Decisions 8 and 11): the item detail card's calls to /api/catalog/[id]: the item, a save (fields or the
// star) and Delete. Each answers the item (or true for Delete), or the route's error code.
type Failed = { failed: string };

async function itemCall(id: string, init: RequestInit, fetchFn: typeof fetch): Promise<Response | Failed> {
  try {
    return await fetchFn(`/api/catalog/${encodeURIComponent(id)}`, { credentials: 'same-origin', ...init });
  } catch {
    return { failed: 'network' };
  }
}

async function itemAnswer(res: Response | Failed): Promise<{ item: ItemDetail } | Failed> {
  if ('failed' in res) return res;
  const body = (await res.json().catch(() => null)) as { item?: ItemDetail; error?: { code?: unknown } } | null;
  if (res.status === 200 && body?.item && typeof body.item.id === 'string') return { item: body.item };
  return { failed: typeof body?.error?.code === 'string' ? body.error.code : 'failed' };
}

export async function fetchItemDetail(id: string, fetchFn: typeof fetch = fetch): Promise<{ item: ItemDetail } | Failed> {
  return itemAnswer(await itemCall(id, { method: 'GET' }, fetchFn));
}

export async function saveItemDetail(
  id: string,
  edit: ItemEdit,
  fetchFn: typeof fetch = fetch,
): Promise<{ item: ItemDetail } | Failed> {
  return itemAnswer(
    await itemCall(
      id,
      { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(edit) },
      fetchFn,
    ),
  );
}

export async function deleteItem(id: string, fetchFn: typeof fetch = fetch): Promise<true | Failed> {
  const res = await itemCall(id, { method: 'DELETE' }, fetchFn);
  if ('failed' in res) return res;
  if (res.status === 204) return true;
  const body = (await res.json().catch(() => null)) as { error?: { code?: unknown } } | null;
  return { failed: typeof body?.error?.code === 'string' ? body.error.code : 'failed' };
}
