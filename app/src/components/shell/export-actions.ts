// EZD-721 (08 Exports "Permit set | One vector PDF per set"; assumptions EZD-721 "Permit set (PDF) from EZD-715"): the
// Export menu's actions. The permit set drains the editor's outbox first, so the PDF holds the latest edits (as Issue
// and Send do, EZD-717), starts the export job (POST /api/projects/[id]/exports), waits for it (GET /api/jobs/[id]),
// then downloads each file through its signed link (GET /api/projects/[id]/exports?job=). The Q-0209 tick before a PDF
// export is EZD-736's; the progress bar on the Sheets screen is EZD-722's.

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

export async function exportPermitSet(
  projectId: string,
  sync: ExportSync | null,
  deps: ExportDeps,
): Promise<ExportOutcome> {
  if (sync !== null) {
    await sync.flush();
    const status = sync.getState().status;
    if (status !== 'idle' && status !== 'saved') return 'unsaved';
  }
  const base = `/api/projects/${encodeURIComponent(projectId)}/exports`;
  try {
    const start = await deps.fetch(base, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ set: 'permit' }),
    });
    const jobId = start.status === 202 ? (await json<{ jobId?: unknown }>(start))?.jobId : undefined;
    if (typeof jobId !== 'string') return 'failed';
    let status: JobStatus = 'queued';
    for (let i = 0; i < POLL_LIMIT; i++) {
      await deps.wait(POLL_MS);
      const res = await deps.fetch(`/api/jobs/${encodeURIComponent(jobId)}`, { cache: 'no-store' });
      if (!res.ok) return 'failed';
      status = (await json<{ job?: { status?: JobStatus } }>(res))?.job?.status ?? 'failed';
      if (status === 'done' || status === 'failed') break;
    }
    if (status !== 'done') return 'failed';
    const filesRes = await deps.fetch(`${base}?job=${encodeURIComponent(jobId)}`, { cache: 'no-store' });
    if (!filesRes.ok) return 'failed';
    const files = (await json<{ files?: { name: string; url: string }[] }>(filesRes))?.files;
    if (!Array.isArray(files) || files.length === 0) return 'failed';
    for (const f of files) deps.download(f.url, f.name);
    return 'done';
  } catch {
    return 'failed';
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
