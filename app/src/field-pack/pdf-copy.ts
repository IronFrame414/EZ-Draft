// EZD-1411 (S17 Controls "Save PDF: Downloads the field pack PDF (in the user's language) to the phone. Works offline
// from the cached pack"; States "Error: PDF ... failure with Retry"; vault/build/assumptions/EZD-1411.md Settled
// "Offline Save PDF": "The issue's PDFs are stored by the worker on each online open (EZD-1401 pattern)"): the pack's
// PDF on this phone. On each load of the field pack page the worker stores the answer of
// GET /api/projects/<id>/field-pack/pdf/<issue>/<language> in its project cache (sw-rules.mjs warmFieldPdf): under
// the project's own address, so sign-out and the cache budget cover it. Save PDF reads that copy (no network needed),
// else downloads and stores it under the same address while online, and hands the file to the phone through a blob
// link named as the server names it. This file is loaded with the Measure sheet (MeasurePanel.tsx), not with the
// page, so the page's first download stays within its budget (11 Budgets download.field-pack; CLAUDE.md rule 11).
import { PROJECT_CACHE } from '../lib/pwa/sw-constants.mjs';
import type { Language } from '../lib/messages/types';

type Store = Pick<CacheStorage, 'open'>;

const defaultStore = (): Store | undefined => (typeof caches === 'undefined' ? undefined : caches);

/** The issue's PDF in the language: /api/projects/<id>/field-pack/pdf/<issue>/<en|es>. */
export function pdfPath(projectId: string, issueId: string, language: Language): string {
  return `/api/projects/${encodeURIComponent(projectId)}/field-pack/pdf/${encodeURIComponent(issueId)}/${language}`;
}

const absolute = (path: string, origin: string) => new URL(path, origin).href;

const isPdf = (res: Response) => res.ok && (res.headers.get('content-type') ?? '').startsWith('application/pdf');

export type PdfDeps = {
  store?: Store | undefined;
  fetch?: typeof fetch;
  origin?: string;
};

function depsOf(d: PdfDeps) {
  return {
    store: 'store' in d ? d.store : defaultStore(),
    fetch: d.fetch ?? ((...a: Parameters<typeof fetch>) => globalThis.fetch(...a)),
    origin: d.origin ?? globalThis.location?.origin ?? 'http://localhost',
  };
}

/** Downloads the PDF and stores it on the phone; the answer, or null when there is none (not ready, offline). */
export async function storePdf(path: string, d: PdfDeps = {}): Promise<Response | null> {
  const { store, fetch, origin } = depsOf(d);
  let res: Response;
  try {
    res = await fetch(path, { credentials: 'same-origin' });
  } catch {
    return null;
  }
  if (!isPdf(res)) return null;
  if (store !== undefined) {
    try {
      await (await store.open(PROJECT_CACHE)).put(absolute(path, origin), res.clone());
    } catch {
      /* a full device: the file still downloads now */
    }
  }
  return res;
}

/** The stored copy, or undefined. */
export async function storedPdf(path: string, d: PdfDeps = {}): Promise<Response | undefined> {
  const { store, origin } = depsOf(d);
  if (store === undefined) return undefined;
  try {
    return await (await store.open(PROJECT_CACHE)).match(absolute(path, origin), { ignoreVary: true });
  } catch {
    return undefined;
  }
}

/** The file name of a Content-Disposition header (filename* first), else `fallback`. */
export function fileNameOf(disposition: string | null, fallback: string): string {
  if (disposition === null) return fallback;
  const star = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
  if (star) {
    try {
      return decodeURIComponent(star[1]!.trim());
    } catch {
      /* fall through to the plain name */
    }
  }
  const plain = /filename="([^"]*)"/i.exec(disposition);
  return plain ? plain[1]! : fallback;
}

/** Hands the file to the phone: a blob link clicked with the download name. */
export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// saved: the file was handed to the phone. not_saved: offline with no stored copy. failed: anything else (Retry).
export type SavePdfResult = 'saved' | 'not_saved' | 'failed';

export async function savePdf(
  path: string,
  o: PdfDeps & { online: boolean; download?: (blob: Blob, name: string) => void },
): Promise<SavePdfResult> {
  let res: Response | null | undefined = await storedPdf(path, o);
  if (res === undefined) {
    if (!o.online) return 'not_saved';
    res = await storePdf(path, o);
  }
  if (res === null || res === undefined) return 'failed';
  try {
    const blob = await res.blob();
    (o.download ?? downloadBlob)(blob, fileNameOf(res.headers.get('content-disposition'), 'field-pack.pdf'));
    return 'saved';
  } catch {
    return 'failed';
  }
}
