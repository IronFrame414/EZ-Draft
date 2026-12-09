// EZD-908 (S11 Upload new version; S11 States "New version received: "New rev" badge"; vault/build/assumptions/EZD-908.md
// Settled "Upload new version", "New rev badge and the review pill", "From [Architect]"): the Files tab's references
// and versions, without React.
// - referencesOf: the project's reference rows (GET /api/projects/{id}/references) grouped by reference, each with its
//   versions newest first, in the list's order.
// - hasNewRevision: a ready version newer than the current one has no decision yet.
// - nextUpload: what the "Upload new version" dialog starts with: the letter after the newest version's, and the
//   newest From name typed.
// - uploadVersion: sends the file (source_file kind dxf, signed upload, complete) and asks for the new version
//   (POST .../references/{ref}/versions); answers the conversion job's id.
import { DxfTooLargeRefusal, dxfTooLargeLimit } from '../../lib/defaults/dxf-limits';
import { nextArchRev } from '../../lib/reference/arch-rev';
import { uploadFile, type SignedUpload } from '../../lib/storage/upload';

export type ReferenceVersionRow = {
  id: string;
  referenceId: string;
  versionNo: number;
  isCurrent: boolean;
  status: 'ready' | 'failed';
  revLabel: string | null;
  sourceName: string | null;
  decision: 'kept' | 'accepted' | null;
  receivedAt: string | null;
};

export type ReferenceGroup = { referenceId: string; versions: ReferenceVersionRow[] };

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/** The rows of the references route, checked by shape only (the server answers its own read). */
export function versionRowsOf(body: unknown): ReferenceVersionRow[] {
  const refs = (body as { references?: unknown } | null)?.references;
  if (!Array.isArray(refs)) return [];
  return refs.flatMap((r: Record<string, unknown>) => {
    const id = str(r?.id);
    if (id === null || (r.status !== 'ready' && r.status !== 'failed')) return [];
    const decision = r.decision === 'kept' || r.decision === 'accepted' ? r.decision : null;
    return [
      {
        id,
        referenceId: str(r.referenceId) ?? id,
        versionNo: typeof r.versionNo === 'number' ? r.versionNo : 1,
        isCurrent: r.isCurrent !== false,
        status: r.status,
        revLabel: str(r.revLabel),
        sourceName: str(r.sourceName),
        decision,
        receivedAt: str(r.receivedAt),
      },
    ];
  });
}

export function referencesOf(rows: readonly ReferenceVersionRow[]): ReferenceGroup[] {
  const groups = new Map<string, ReferenceVersionRow[]>();
  for (const r of rows) {
    const list = groups.get(r.referenceId) ?? [];
    list.push(r);
    groups.set(r.referenceId, list);
  }
  return [...groups].map(([referenceId, versions]) => ({
    referenceId,
    versions: [...versions].sort((a, b) => b.versionNo - a.versionNo),
  }));
}

export function hasNewRevision(versions: readonly ReferenceVersionRow[]): boolean {
  const current = versions.find((v) => v.isCurrent);
  if (!current) return false;
  return versions.some(
    (v) => v.versionNo > current.versionNo && v.decision === null && v.status === 'ready',
  );
}

export function nextUpload(versions: readonly ReferenceVersionRow[]): {
  revLabel: string;
  sourceName: string;
} {
  const newest = [...versions].sort((a, b) => b.versionNo - a.versionNo);
  return {
    revLabel: nextArchRev(newest[0]?.revLabel ?? null),
    sourceName: newest.find((v) => v.sourceName !== null)?.sourceName ?? '',
  };
}

export class VersionUploadError extends Error {
  constructor(readonly code: 'not_authorized' | 'upload_failed') {
    super(code);
    this.name = 'VersionUploadError';
  }
}

const post = (body: unknown): RequestInit => ({
  method: 'POST',
  credentials: 'same-origin',
  cache: 'no-store',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

/** The DXF content type the sources bucket takes for a drawing. */
const DXF_TYPE = 'image/vnd.dxf';

export async function uploadVersion(o: {
  projectId: string;
  referenceId: string;
  file: Blob & { name: string };
  revLabel: string;
  sourceName: string;
  fetchImpl?: typeof fetch;
  retryDelaysMs?: readonly number[];
}): Promise<string> {
  const fetchImpl = o.fetchImpl ?? fetch;
  const failed = (code: 'not_authorized' | 'upload_failed' = 'upload_failed') =>
    new VersionUploadError(code);
  try {
    const started = await fetchImpl(
      `/api/projects/${o.projectId}/source-files`,
      post({ kind: 'dxf', originalName: o.file.name, contentType: DXF_TYPE, size: o.file.size }),
    );
    if (started.status === 403) throw failed('not_authorized');
    // EZD-1702: a DXF over the company's largest-file limit, refused before anything is stored.
    if (started.status !== 201) {
      const limit = await dxfTooLargeLimit(started);
      if (limit !== null) throw new DxfTooLargeRefusal(limit);
      throw failed();
    }
    const body = (await started.json()) as { sourceFile: { id: string }; upload: SignedUpload };
    await uploadFile(body.upload, o.file, {
      contentType: DXF_TYPE,
      fetchImpl,
      ...(o.retryDelaysMs !== undefined ? { retryDelaysMs: o.retryDelaysMs } : {}),
    });
    const completed = await fetchImpl(`/api/source-files/${body.sourceFile.id}/complete`, {
      method: 'POST',
      credentials: 'same-origin',
    });
    if (completed.status === 403) throw failed('not_authorized');
    if (completed.status !== 200) throw failed();
    const name = o.sourceName.trim();
    const res = await fetchImpl(
      `/api/projects/${o.projectId}/references/${o.referenceId}/versions`,
      post({
        sourceFileId: body.sourceFile.id,
        revLabel: o.revLabel,
        ...(name !== '' ? { sourceName: name } : {}),
      }),
    );
    if (res.status === 403) throw failed('not_authorized');
    if (res.status !== 202) throw failed();
    const done = (await res.json()) as { jobId?: unknown };
    if (typeof done.jobId !== 'string') throw failed();
    return done.jobId;
  } catch (e) {
    if (e instanceof VersionUploadError) throw e;
    if (e instanceof DxfTooLargeRefusal) throw e;
    throw failed();
  }
}

// EZD-910: a Keep or Accept changes the versions' current flag and decision; the Files tab's list, open at the same
// time as the diff inspector, reads them again.
const versionListeners = new Set<() => void>();

/** Listens for a saved Keep or Accept; answers the unsubscribe. */
export function onVersionsChanged(listener: () => void): () => void {
  versionListeners.add(listener);
  return () => {
    versionListeners.delete(listener);
  };
}

/** Tells every listener the versions changed. */
export function versionsChanged(): void {
  for (const l of [...versionListeners]) l();
}
