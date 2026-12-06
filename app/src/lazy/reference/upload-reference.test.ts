// EZD-922a (S11 States "Empty: ... prompt to upload DXF"; vault/build/assumptions/EZD-922a.md Settled "Empty and
// error", Open "First upload"): Upload DXF sends the file as a DXF drawing, then asks the references route for the
// conversion with the first letter, "A". The app routes are stubbed and the signed upload goes to the in-memory TUS
// server (CLAUDE.md rule 5), as EZD-908's uploadVersion test.
import { describe, expect, it } from 'vitest';
import { createFakeTus } from '../../../test-utils/storage/fake-tus';
import { ReferenceUploadError, uploadReference } from './upload-reference';

const file = Object.assign(new Blob(['0\nEOF\n']), { name: 'A-101.dxf' });

function stub(statuses: { start?: number; complete?: number; reference?: number } = {}) {
  const calls: Array<{ url: string; body: unknown }> = [];
  const tus = createFakeTus();
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (!url.startsWith('/api/')) return tus.fetchImpl(input, init);
    calls.push({ url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
    if (url.endsWith('/source-files'))
      return Response.json(
        {
          sourceFile: { id: 'sf-1' },
          upload: { bucket: 'sources', path: 't/p/sf-1', token: 'tok', url: 'https://storage.test/sign/1' },
        },
        { status: statuses.start ?? 201 },
      );
    if (url.endsWith('/complete')) return Response.json({}, { status: statuses.complete ?? 200 });
    if (url.endsWith('/references'))
      return Response.json({ jobId: 'job-1' }, { status: statuses.reference ?? 202 });
    return new Response(null, { status: 404 });
  }) as typeof fetch;
  return { calls, fetchImpl };
}

describe('EZD-922a uploadReference', () => {
  it('sends the DXF, completes it, then queues the reference with the letter A', async () => {
    const { calls, fetchImpl } = stub();
    const jobId = await uploadReference({ projectId: 'p', file, fetchImpl, retryDelaysMs: [0] });
    expect(jobId).toBe('job-1');
    expect(calls[0]).toEqual({
      url: '/api/projects/p/source-files',
      body: { kind: 'dxf', originalName: 'A-101.dxf', contentType: 'image/vnd.dxf', size: file.size },
    });
    expect(calls.some((c) => c.url === '/api/source-files/sf-1/complete')).toBe(true);
    expect(calls.at(-1)).toEqual({
      url: '/api/projects/p/references',
      body: { sourceFileId: 'sf-1', revLabel: 'A' },
    });
  });

  it('a 403 anywhere is not_authorized; any other failure is upload_failed', async () => {
    for (const [statuses, code] of [
      [{ start: 403 }, 'not_authorized'],
      [{ reference: 403 }, 'not_authorized'],
      [{ start: 500 }, 'upload_failed'],
      [{ complete: 409 }, 'upload_failed'],
      [{ reference: 409 }, 'upload_failed'],
    ] as const) {
      const { fetchImpl } = stub(statuses);
      const failed = await uploadReference({ projectId: 'p', file, fetchImpl, retryDelaysMs: [0] }).catch(
        (e: unknown) => e,
      );
      expect(failed, JSON.stringify(statuses)).toBeInstanceOf(ReferenceUploadError);
      expect((failed as ReferenceUploadError).code).toBe(code);
    }
  });
});
