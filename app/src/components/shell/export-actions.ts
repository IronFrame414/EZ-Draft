// EZD-721 (08 Exports "Permit set | One vector PDF per set"; assumptions EZD-721 "Permit set (PDF) from EZD-715"): the
// Export menu's actions. The permit set drains the editor's outbox first, so the PDF holds the latest edits (as Issue
// and Send do, EZD-717), starts the export job (POST /api/projects/[id]/exports), waits for it (GET /api/jobs/[id]),
// then downloads each file through its signed link (GET /api/projects/[id]/exports?job=). The Q-0209 tick before a PDF
// export is EZD-736's; the progress bar on the Sheets screen is EZD-722's.
// EZD-723 (08 Submittal profile settings 2 "Download options: one PDF per set (default) or one page at a time"; S13
// Data shown "Output readout ... A Download one page at a time option is also offered"; assumptions EZD-723 Settled):
// the Sheets inspector's Output choice (`outputChoice`, per project, held for the page's life) is what the permit set
// export sends as its `split`; with no choice made nothing is sent, so the profile's file split applies. Its default is
// the profile's split (readOutputDefault, GET /api/projects/[id]/exports). runPermitExport answers the files with
// their signed links; an export of more than one file lists them with "Download all" (downloadAll, one after another,
// no zip) instead of handing the browser many files at once.
// EZD-736 (Q-0209; AC-EZD-736-1): runPermitExport and runScopeExport are called only once the responsibility box is
// ticked (the Permit set and Scope PDF dialogs), and every export POST says so with acknowledged: true; the route
// refuses one without it.
// EZD-913 (08 Exports "CAD | DXF"; assumptions EZD-913 Settled): runCadExport drains the outbox, runs the CAD (DXF) run
// of the export job for the open floor (null: the lowest) and answers its one file. No tick box (Q-0209 names PDFs).
// EZD-815 (vault/build/assumptions/EZD-815.md Settled "Export entry and job"; Q-0209): runDetailExport drains the
// outbox, so the PDF holds the detail as last edited, runs the detail PDF run of the export job for the open detail at
// 24x36, 11x17 or phone, and answers its one file. Called only once the responsibility box is ticked.
import type { PreviewPage } from '../../lib/sheets/detail-sheet';

/** The editor's outbox; null when there is none. */
export type ExportSync = { flush(): Promise<void>; getState(): { status: string } };

export type ExportDeps = {
  readonly fetch: typeof fetch;
  /** Waits between two reads of the job. */
  readonly wait: (ms: number) => Promise<void>;
  /** Hands one file to the browser. */
  readonly download: (url: string, name: string) => void;
};

export type ExportOutcome = 'done' | 'unsaved' | 'failed';

/** One PDF per set or one page (sheet) at a time (server/jobs/pdf-export/file-name.ts EXPORT_SPLITS). */
export type OutputSplit = 'set' | 'sheet';

/** One file of a finished export: the name it saves as and its signed link. */
export type ExportFileLink = { readonly name: string; readonly url: string };

export type ExportRun =
  | { readonly outcome: 'done'; readonly files: readonly ExportFileLink[] }
  | { readonly outcome: 'unsaved' | 'failed' };

/** The pause between two files of Download all. */
export const DOWNLOAD_GAP_MS = 400;

/** Time between two reads of the export job, and how many reads before giving up (10 minutes). */
export const POLL_MS = 1000;
export const POLL_LIMIT = 600;

type JobStatus = 'queued' | 'running' | 'done' | 'failed' | string;

async function json<T>(res: Response): Promise<T | null> {
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/** Drains the outbox, runs one permit export (with `split` when given) and answers its files. */
export async function runPermitExport(
  projectId: string,
  sync: ExportSync | null,
  deps: ExportDeps,
  split?: OutputSplit,
): Promise<ExportRun> {
  return runExportJob(projectId, sync, deps, split === undefined ? { set: 'permit' } : { set: 'permit', split });
}

/**
 * EZD-735: runs the Scope PDF of one version (null: the working copy, whose outbox is drained first so the PDF holds
 * the latest edits; a sent version is frozen, so nothing is drained) and answers its file.
 */
export async function runScopeExport(
  projectId: string,
  sync: ExportSync | null,
  deps: ExportDeps,
  versionId: string | null,
  picks?: ScopePicks,
): Promise<ExportRun> {
  // EZD-737: only the picks made are sent (none: the drawings of the base model, as before).
  const picked = Object.fromEntries(Object.entries(picks ?? {}).filter(([, v]) => v !== null));
  return runExportJob(projectId, versionId === null ? sync : null, deps, { scope: { versionId, ...picked } });
}

/**
 * EZD-737: the Scope PDF's design option (null: the base model) and the renders printed in place of the Before and
 * After drawings (null: the drawing).
 */
export type ScopePicks = {
  readonly designOptionId: string | null;
  readonly before: string | null;
  readonly after: string | null;
};

/** EZD-737: the design options and renders a Scope PDF can use (GET /api/projects/[id]/exports?scope=renders). */
export type ScopeRenderOptions = {
  readonly options: readonly { readonly id: string; readonly caption: string }[];
  readonly renders: readonly { readonly id: string; readonly caption: string; readonly designOptionId: string | null }[];
};

/** The project's design options and approved renders, newest render first; null when they cannot be read. */
export async function readScopeRenderOptions(
  projectId: string,
  fetchFn: typeof fetch,
): Promise<ScopeRenderOptions | null> {
  try {
    const res = await fetchFn(`/api/projects/${encodeURIComponent(projectId)}/exports?scope=renders`, {
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const body = await json<{ options?: unknown; renders?: unknown }>(res);
    if (!Array.isArray(body?.options) || !Array.isArray(body?.renders)) return null;
    const isRow = (v: unknown): v is { id: string; caption: string } =>
      typeof v === 'object' &&
      v !== null &&
      typeof (v as { id?: unknown }).id === 'string' &&
      typeof (v as { caption?: unknown }).caption === 'string';
    return {
      options: body.options.filter(isRow).map((o) => ({ id: o.id, caption: o.caption })),
      renders: body.renders.filter(isRow).map((r) => {
        const option = (r as { designOptionId?: unknown }).designOptionId;
        return { id: r.id, caption: r.caption, designOptionId: typeof option === 'string' ? option : null };
      }),
    };
  } catch {
    return null;
  }
}

/** EZD-913: drains the outbox, runs the CAD (DXF) export of the open floor and the permit set's sheets. */
export async function runCadExport(
  projectId: string,
  sync: ExportSync | null,
  deps: ExportDeps,
  level: string | null,
): Promise<ExportRun> {
  return runExportJob(projectId, sync, deps, { cad: { level } });
}

/** EZD-815: the detail PDF's pages, the print preview's. */
export type DetailPage = PreviewPage;

/** EZD-815: drains the outbox and runs the detail PDF of one detail on one page. */
export async function runDetailExport(
  projectId: string,
  sync: ExportSync | null,
  deps: ExportDeps,
  detailId: string,
  page: DetailPage,
): Promise<ExportRun> {
  return runExportJob(projectId, sync, deps, { detail: { detailId, page } });
}

/** EZD-735: one version a Scope PDF can be made from (GET /api/projects/[id]/exports?scope=versions). */
export type ScopeVersionOption = { readonly id: string; readonly kind: 'version' | 'revision'; readonly no: number };

/** The project's sent versions and revisions, newest first; null when they cannot be read. */
export async function readScopeVersionOptions(
  projectId: string,
  fetchFn: typeof fetch,
): Promise<ScopeVersionOption[] | null> {
  try {
    const res = await fetchFn(`/api/projects/${encodeURIComponent(projectId)}/exports?scope=versions`, {
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const list = (await json<{ versions?: unknown }>(res))?.versions;
    if (!Array.isArray(list)) return null;
    return list.filter(
      (v): v is ScopeVersionOption =>
        typeof v === 'object' &&
        v !== null &&
        typeof (v as ScopeVersionOption).id === 'string' &&
        ((v as ScopeVersionOption).kind === 'version' || (v as ScopeVersionOption).kind === 'revision') &&
        typeof (v as ScopeVersionOption).no === 'number',
    );
  } catch {
    return null;
  }
}

// Drains the outbox (when given), starts one export job with `body`, waits for it and answers its files.
async function runExportJob(
  projectId: string,
  sync: ExportSync | null,
  deps: ExportDeps,
  body: Record<string, unknown>,
): Promise<ExportRun> {
  if (sync !== null) {
    await sync.flush();
    const status = sync.getState().status;
    if (status !== 'idle' && status !== 'saved') return { outcome: 'unsaved' };
  }
  const failed = { outcome: 'failed' } as const;
  const base = `/api/projects/${encodeURIComponent(projectId)}/exports`;
  try {
    const start = await deps.fetch(base, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ acknowledged: true, ...body }),
    });
    const jobId = start.status === 202 ? (await json<{ jobId?: unknown }>(start))?.jobId : undefined;
    if (typeof jobId !== 'string') return failed;
    let status: JobStatus = 'queued';
    for (let i = 0; i < POLL_LIMIT; i++) {
      await deps.wait(POLL_MS);
      const res = await deps.fetch(`/api/jobs/${encodeURIComponent(jobId)}`, { cache: 'no-store' });
      if (!res.ok) return failed;
      status = (await json<{ job?: { status?: JobStatus } }>(res))?.job?.status ?? 'failed';
      if (status === 'done' || status === 'failed') break;
    }
    if (status !== 'done') return failed;
    const filesRes = await deps.fetch(`${base}?job=${encodeURIComponent(jobId)}`, { cache: 'no-store' });
    if (!filesRes.ok) return failed;
    const files = (await json<{ files?: ExportFileLink[] }>(filesRes))?.files;
    if (!Array.isArray(files) || files.length === 0) return failed;
    return { outcome: 'done', files };
  } catch {
    return failed;
  }
}

/**
 * EZD-1212 (assumptions EZD-1212 Settled "Who downloads, and the Q-0209 box"): the Selections PDF of the project's
 * newest approved client send, made at approval (no job here). Called only once the responsibility box is ticked.
 * `none`: no approved send; `preparing`: the file is not written yet.
 * EZD-2147 (Josh Q-0933): `denied`, the route's 403: the send has the allowance summary and the member does not hold
 * See sell prices.
 */
export type SelectionsPdfRun =
  | { outcome: 'ready'; url: string; name: string }
  | { outcome: 'preparing' | 'none' | 'denied' | 'failed' };

/**
 * EZD-2147 (AC-EZD-2147-2): whether the Selections PDF is refused to this member for want of See sell prices (the
 * newest approved send has the allowance summary), asked when the Export menu opens. Any failure answers false: the
 * item stays usable and the route's 403 still refuses at Export.
 */
export async function selectionsPdfNeedsSellPrices(
  projectId: string,
  deps: Pick<ExportDeps, 'fetch'>,
): Promise<boolean> {
  try {
    const res = await deps.fetch(`/api/projects/${encodeURIComponent(projectId)}/selections-pdf`, {
      cache: 'no-store',
    });
    if (!res.ok) return false;
    const body = await json<{ sellPricesRequired?: unknown }>(res);
    return body?.sellPricesRequired === true;
  } catch {
    return false;
  }
}

export async function runSelectionsPdf(projectId: string, deps: ExportDeps): Promise<SelectionsPdfRun> {
  try {
    const res = await deps.fetch(`/api/projects/${encodeURIComponent(projectId)}/selections-pdf`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ acknowledged: true }),
    });
    if (res.status === 404) return { outcome: 'none' };
    if (res.status === 403) return { outcome: 'denied' };
    if (!res.ok) return { outcome: 'failed' };
    const body = await json<{ status?: unknown; url?: unknown; name?: unknown }>(res);
    if (body?.status === 'preparing') return { outcome: 'preparing' };
    if (body?.status !== 'ready' || typeof body.url !== 'string' || typeof body.name !== 'string') {
      return { outcome: 'failed' };
    }
    return { outcome: 'ready', url: body.url, name: body.name };
  } catch {
    return { outcome: 'failed' };
  }
}

/** Runs the permit export and downloads each of its files. */
export async function exportPermitSet(
  projectId: string,
  sync: ExportSync | null,
  deps: ExportDeps,
  split?: OutputSplit,
): Promise<ExportOutcome> {
  const run = await runPermitExport(projectId, sync, deps, split);
  if (run.outcome !== 'done') return run.outcome;
  for (const f of run.files) deps.download(f.url, f.name);
  return 'done';
}

/** Download all: each file in turn, a short pause between two. */
export async function downloadAll(files: readonly ExportFileLink[], deps: ExportDeps): Promise<void> {
  for (const [i, f] of files.entries()) {
    if (i > 0) await deps.wait(DOWNLOAD_GAP_MS);
    deps.download(f.url, f.name);
  }
}

// The Output choice of each project, held for the page's life and read by the Export menu at press time. `chosen` is
// what the member picked (absent: the profile's split applies); `byDefault` the profile's split, read once.
const outputs = new Map<string, { chosen?: OutputSplit; byDefault?: OutputSplit; tried?: boolean }>();
const outputListeners = new Set<() => void>();
const changed = () => {
  for (const l of outputListeners) l();
};

export const outputChoice = {
  /** The member's choice for the project; undefined when none was made. */
  chosen(projectId: string): OutputSplit | undefined {
    return outputs.get(projectId)?.chosen;
  },
  /** What the Output row shows: the choice, else the profile's split; undefined before the default is read. */
  shown(projectId: string): OutputSplit | undefined {
    const o = outputs.get(projectId);
    return o?.chosen ?? o?.byDefault;
  },
  choose(projectId: string, split: OutputSplit): void {
    outputs.set(projectId, { ...outputs.get(projectId), chosen: split });
    changed();
  },
  setDefault(projectId: string, split: OutputSplit): void {
    outputs.set(projectId, { ...outputs.get(projectId), byDefault: split });
    changed();
  },
  /** True once the default read was started for the project, so it is read at most once per page. */
  tried(projectId: string): boolean {
    return outputs.get(projectId)?.tried === true;
  },
  markTried(projectId: string): void {
    outputs.set(projectId, { ...outputs.get(projectId), tried: true });
  },
  subscribe(listener: () => void): () => void {
    outputListeners.add(listener);
    return () => {
      outputListeners.delete(listener);
    };
  },
  /** Tests: forget every choice. */
  reset(): void {
    outputs.clear();
    changed();
  },
};

/** Reads the profile's split (GET /api/projects/[id]/exports); null when it cannot be read (no Export, offline). */
export async function readOutputDefault(projectId: string, fetchFn: typeof fetch): Promise<OutputSplit | null> {
  try {
    const res = await fetchFn(`/api/projects/${encodeURIComponent(projectId)}/exports`, { cache: 'no-store' });
    if (!res.ok) return null;
    const split = (await json<{ split?: unknown }>(res))?.split;
    return split === 'set' || split === 'sheet' ? split : null;
  } catch {
    return null;
  }
}

/** Hands a link to the browser as a download. */
export function downloadLink(url: string, name: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Hands CSV text to the browser as a file download. */
export function downloadCsv(name: string, csv: string): void {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  downloadLink(url, name);
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export const browserExportDeps: ExportDeps = {
  fetch: (input, init) => fetch(input, init),
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  download: downloadLink,
};
