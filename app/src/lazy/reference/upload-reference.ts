// EZD-922a (S11 States "Empty: no reference uploaded; prompt to upload DXF", "Unreadable file: error message with
// Upload again"; vault/build/assumptions/EZD-922a.md Settled "Empty and error", Open "First upload"): a project's first
// reference from the reference canvas. The DXF goes up as EZD-908's Upload new version sends a file (source file
// started, the bytes through the signed upload, the upload completed); then the references route queues the
// conversion job and answers its id. The architect's letter is the first one, "A" (EZD-306's prefill for a new
// reference).
import { DxfTooLargeRefusal, dxfTooLargeLimit } from '../../lib/defaults/dxf-limits';
import { ARCH_REV_FIRST } from '../../lib/reference/arch-rev';
import { uploadFile, type SignedUpload } from '../../lib/storage/upload';

export class ReferenceUploadError extends Error {
  constructor(readonly code: 'not_authorized' | 'upload_failed') {
    super(code);
    this.name = 'ReferenceUploadError';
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

/** Uploads one DXF as the project's reference; answers the conversion job's id. */
export async function uploadReference(o: {
  projectId: string;
  file: Blob & { name: string };
  fetchImpl?: typeof fetch;
  retryDelaysMs?: readonly number[];
}): Promise<string> {
  const fetchImpl = o.fetchImpl ?? fetch;
  const failed = (code: 'not_authorized' | 'upload_failed' = 'upload_failed') =>
    new ReferenceUploadError(code);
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
    const res = await fetchImpl(
      `/api/projects/${o.projectId}/references`,
      post({ sourceFileId: body.sourceFile.id, revLabel: ARCH_REV_FIRST }),
    );
    if (res.status === 403) throw failed('not_authorized');
    if (res.status !== 202) throw failed();
    const done = (await res.json()) as { jobId?: unknown };
    if (typeof done.jobId !== 'string') throw failed();
    return done.jobId;
  } catch (e) {
    if (e instanceof ReferenceUploadError) throw e;
    if (e instanceof DxfTooLargeRefusal) throw e;
    throw failed();
  }
}
