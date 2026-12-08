// EZD-1019 (vault/spikes/EZD-1018.md Decision "Viewing (EZD-1019): go" items 1-3; vault/build/assumptions/EZD-1019.md
// Settled "Parts that do not wait on the spike"): what View in AR opens. AR Quick Look shows a USDZ from an
// `<a rel="ar">` link; the entry is shown only where `relList.supports('ar')` is true (no user-agent sniffing). The
// link is the newest exported USDZ of the current version (GET /api/projects/[id]/exports/model answers its signed
// URL), else a USDZ the browser builds from the open model (EZD-1014's export scene, in metres, Y up: true scale) and
// opens as a local object URL. `#allowsContentScaling=0` asks Quick Look not to pinch-scale the model.
import type { Objects } from '../../editor/model/patches';

/** The fragment that asks AR Quick Look to keep the model at true scale (model-viewer's ar-scale="fixed"). */
export const AR_FIXED_SCALE = 'allowsContentScaling=0';

/** The USDZ type AR Quick Look reads. */
export const USDZ_TYPE = 'model/vnd.usdz+zip';

/** A signed link lasts 900 s; one older than this is asked for again before it is opened. */
export const SIGNED_URL_FRESH_MS = 800_000;

/** True where the browser opens `<a rel="ar">` links in AR Quick Look (Safari on iPhone and iPad). */
export function arSupported(doc: Pick<Document, 'createElement'> | undefined = globalThis.document): boolean {
  if (doc === undefined) return false;
  try {
    const rel = doc.createElement('a').relList;
    return typeof rel?.supports === 'function' && rel.supports('ar');
  } catch {
    return false;
  }
}

/** The link's href: the file's URL with the fixed-scale fragment (joined with & to a fragment already there). */
export function arHref(url: string): string {
  const hash = url.indexOf('#');
  if (hash === -1) return `${url}#${AR_FIXED_SCALE}`;
  return hash === url.length - 1 ? `${url}${AR_FIXED_SCALE}` : `${url}&${AR_FIXED_SCALE}`;
}

/** The newest exported USDZ of the current version as a signed URL, or null when the browser must build one. */
export async function storedUsdzUrl(
  projectId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  const res = await fetchImpl(`/api/projects/${encodeURIComponent(projectId)}/exports/model`, {
    headers: { accept: 'application/json' },
  });
  if (res.status !== 200) return null;
  const body = (await res.json().catch(() => null)) as { url?: unknown } | null;
  return typeof body?.url === 'string' ? body.url : null;
}

/** The USDZ of the objects, built in the browser by the EZD-1014 exporter (loaded only now). */
export async function buildUsdz(objects: Objects): Promise<Blob> {
  const { buildExportScene, disposeExportScene, writeUsdz } = await import('../exporters/model-export');
  const scene = await buildExportScene(objects);
  try {
    const bytes = await writeUsdz(scene);
    return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: USDZ_TYPE });
  } finally {
    disposeExportScene(scene);
  }
}

/** A link ready to open: its URL, whether it is a local object URL (revoked when dropped), and when it was made. */
export type ArSource = { readonly url: string; readonly local: boolean; readonly at: number };

export type ArSourceDeps = {
  readonly stored?: (projectId: string) => Promise<string | null>;
  /** Null: no build here (the look-ahead asks only for the stored link). */
  readonly build?: ((objects: Objects) => Promise<Blob>) | null;
  readonly objectUrl?: (blob: Blob) => string;
  readonly now?: () => number;
};

/** The stored USDZ when it is the current version's, else one built from the objects; null when there is no model. */
export async function prepareArSource(
  projectId: string,
  objects: () => Objects | null,
  deps: ArSourceDeps = {},
): Promise<ArSource | null> {
  const now = deps.now ?? Date.now;
  let stored: string | null = null;
  try {
    stored = await (deps.stored ?? storedUsdzUrl)(projectId);
  } catch {
    stored = null;
  }
  if (stored !== null) return { url: stored, local: false, at: now() };
  if (deps.build === null) return null;
  const model = objects();
  if (model === null) return null;
  const blob = await (deps.build ?? buildUsdz)(model);
  const url = (deps.objectUrl ?? ((b: Blob) => URL.createObjectURL(b)))(blob);
  return { url, local: true, at: now() };
}

/** Whether a prepared link can still be opened: a local one until the model changes, a signed one for 800 s. */
export function sourceFresh(source: ArSource | null, now: number): source is ArSource {
  if (source === null) return false;
  return source.local || now - source.at < SIGNED_URL_FRESH_MS;
}
