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
import type { DrawerItem, ItemDetail, ItemEdit } from '../../lib/catalog/catalog';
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

// EZD-1606 (S09 Controls "Save to company library", "Add to catalog", "Add and place"): saves the card's item through
// POST /api/catalog; `library` is the Save to company library box (off: this project only). The chosen Spec sheet PDF
// and Texture/photo files are not sent (vault/build/assumptions/EZD-1606.md). 201 `{ item }`, else the route's code.
// EZD-1609: `projectId` null saves an item typed by hand on the company catalog page (company library, no read).
export async function saveCatalogItem(
  projectId: string | null,
  library: boolean,
  item: NewCatalogItem,
  fetchFn: typeof fetch = fetch,
): Promise<{ item: DrawerItem } | { failed: string }> {
  const { specSheet: _spec, texture: _texture, ...fields } = item;
  void _spec;
  void _texture;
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
  if (res.status === 201 && body?.item && typeof body.item.id === 'string') return { item: body.item };
  return { failed: typeof body?.error?.code === 'string' ? body.error.code : 'failed' };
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
