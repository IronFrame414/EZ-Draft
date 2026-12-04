// EZD-2071: how a refused resume became a bare 15 s timeout in storage.db.test.ts T13 (AC-EZD-2071-1), and the
// waits on Storage's state holding 10 times in a row while other lanes' gates run (AC-EZD-2071-3). Expected values:
// uploadFile's decided retry waits (0, 1, 3 and 5 s, src/lib/storage/upload.ts), EZD-132's sizes (a 7,340,155 byte
// file, 6,291,456 byte chunks, a 1,048,699 byte tail) and Storage's own answers (200, then 400 InvalidJWT).
// The first test uses a stub fetch and a stub clock; the second runs on the lane's Storage, like storage.db.test.ts.
// It starts no busy processes of its own: one per core, as this test first had, slowed every other lane's gate, took
// this test from 22 s to over 120 s, and outlived a timed-out run (12 processes left at full speed, 2026-12-04).
import { createHash, randomBytes } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { uploadFile, UploadError, type SignedUpload } from '../../src/lib/storage/upload';
import {
  completeSourceFileUpload,
  readObject,
  signedDownloadUrl,
  startSourceFileUpload,
  type DbClient,
} from '../../src/server/storage/index';
import {
  adminDb,
  claimsOf,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  signIn,
  type Member,
  type Session,
} from '../rls/fixtures';
import {
  waitForResumableUploadOffset,
  waitForStorageClock,
  waitForStorageReady,
} from './storage-state';

const X_BYTES = 7340155;
const CHUNK = 6291456;
const TAIL = 1048699;
const PDF = 'application/pdf';
const ROUNDS = 10;

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const methodOf = (input: RequestInfo | URL, init?: RequestInit) =>
  (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();

describe('EZD-2071 cause: a refused resume and uploadFile’s own retries', () => {
  const upload: SignedUpload = {
    bucket: 'sources',
    path: 't/p/f',
    token: 'tok',
    url: 'http://storage.example.test/storage/v1/upload/resumable/sign',
  };
  const resumeUrl = 'http://storage.example.test/storage/v1/upload/resumable/abc';

  afterEach(() => {
    vi.useRealTimers();
  });

  // Storage as a stub: the upload sits at CHUNK; the first `refusals` HEADs answer 423 (the upload is locked).
  function stubStorage(refusals: number) {
    const calls: string[] = [];
    let heads = 0;
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const method = methodOf(input, init);
      calls.push(method);
      if (method === 'HEAD') {
        heads += 1;
        if (heads <= refusals) return new Response(null, { status: 423 });
        return new Response(null, { status: 200, headers: { 'Upload-Offset': String(CHUNK) } });
      }
      return new Response(null, { status: 204, headers: { 'Upload-Offset': String(X_BYTES) } });
    }) as typeof fetch;
    return { calls, fetchImpl };
  }

  it('AC-EZD-2071-1 cause: the resume’s retries wait 9 s of the 15 s limit and cannot pass the two-call check', async () => {
    vi.useFakeTimers();
    const file = new Blob([new Uint8Array(X_BYTES)]);

    // Storage keeps refusing: T13's resume, as it was (default retries), sleeps 0 + 1 + 3 + 5 s before it gives up.
    const refusing = stubStorage(Number.POSITIVE_INFINITY);
    const t0 = Date.now();
    const settled = uploadFile(upload, file, {
      contentType: PDF,
      resumeUrl,
      fetchImpl: refusing.fetchImpl,
    }).then(
      () => null,
      (e: unknown) => e,
    );
    await vi.runAllTimersAsync();
    const err = await settled;
    expect(Date.now() - t0).toBe(9000);
    expect(err).toBeInstanceOf(UploadError);
    expect((err as UploadError).code).toBe('upload_interrupted');
    expect(refusing.calls).toEqual(['HEAD', 'HEAD', 'HEAD', 'HEAD', 'HEAD']);

    // Storage refuses once: the retry finishes the upload, but T13 checks for exactly HEAD then PATCH, so a retry
    // never turned a refusal into a pass; it only used up the limit.
    const once = stubStorage(1);
    const retried = uploadFile(upload, file, {
      contentType: PDF,
      resumeUrl,
      fetchImpl: once.fetchImpl,
    });
    await vi.runAllTimersAsync();
    await retried;
    expect(once.calls).toEqual(['HEAD', 'HEAD', 'PATCH']);
    expect(once.calls).not.toEqual(['HEAD', 'PATCH']);

    // As T13 runs it now (no retry): the refusal ends the upload at once, by name, with no wait.
    const now = stubStorage(1);
    const t1 = Date.now();
    const direct = await uploadFile(upload, file, {
      contentType: PDF,
      resumeUrl,
      retryDelaysMs: [],
      fetchImpl: now.fetchImpl,
    }).then(
      () => null,
      (e: unknown) => e,
    );
    expect((direct as UploadError).code).toBe('upload_interrupted');
    expect(Date.now() - t1).toBe(0);
    expect(now.calls).toEqual(['HEAD']);
  });
});

describe('EZD-2071 storage waits, 10 rounds in a row', () => {
  const X = new Uint8Array(randomBytes(X_BYTES));
  const objects: string[] = [];
  let tA = '';
  let pA = '';
  let a: Member;
  let sA: Session;
  const db = () => sA.serverDb as unknown as DbClient;

  beforeAll(async () => {
    tA = await createTenant();
    [pA] = await createProjects(tA, 1);
    a = await createMember({ tenantId: tA, scope: 'all' });
    sA = await signIn(a.email);
    await waitForStorageReady({ withinMs: 5000 });
  });

  afterAll(async () => {
    try {
      if (objects.length) await adminDb().storage.from('sources').remove(objects);
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  const start = async () => {
    const started = await startSourceFileUpload(db(), {
      projectId: pA,
      kind: 'pdf',
      originalName: 'plan.pdf',
      contentType: PDF,
      size: X_BYTES,
      uploadedBy: a.appUserId,
    });
    objects.push(started.sourceFile.storagePath);
    return started;
  };

  it('AC-EZD-2071-3 the expiring link and the interrupted upload pass 10 rounds in a row', async () => {
    // This test runs inside every lane's gate, beside the rest of the app suite and the other lanes' gates: that is
    // the load.
    // AC-EZD-2071-4: these are the steps of T12 and T13, the tests that turned the gate red on EZD-2049, EZD-722
    // and EZD-738; the gate passes when they do.
    const first = await start();
    await uploadFile(first.upload, new Blob([X]), { contentType: PDF });
    const whole = await completeSourceFileUpload(db(), first.sourceFile.id);

    for (let round = 1; round <= ROUNDS; round++) {
      const label = `round ${round}`;

      // T12's steps: a 2 s link works now and stops working once Storage's clock has reached its exp.
      const shortUrl = await signedDownloadUrl(
        db(),
        { bucket: 'sources', path: whole.storagePath },
        { expiresIn: 2 },
      );
      const claims = claimsOf(new URL(shortUrl).searchParams.get('token') ?? '');
      const fresh = await fetch(shortUrl);
      expect(fresh.status, label).toBe(200);
      await fresh.arrayBuffer();

      // T13's steps: the second chunk is dropped, then the upload resumes from the offset Storage holds.
      const { sourceFile, upload } = await start();
      let patches = 0;
      const failing = (async (input: RequestInfo | URL, init?: RequestInit) => {
        if (methodOf(input, init) === 'PATCH' && ++patches === 2)
          throw new TypeError('fetch failed');
        return fetch(input, init);
      }) as typeof fetch;
      const err = await uploadFile(upload, new Blob([X]), {
        contentType: PDF,
        retryDelaysMs: [],
        fetchImpl: failing,
      }).then(
        () => null,
        (e: unknown) => e,
      );
      expect(err, label).toBeInstanceOf(UploadError);
      const e = err as UploadError;
      expect(e.offset, label).toBe(CHUNK);
      expect(e.resumeUrl, label).not.toBeNull();

      await waitForResumableUploadOffset(e.resumeUrl ?? '', upload.token, CHUNK, {
        withinMs: 5000,
      });
      const calls: Array<{ method: string; bytes: number }> = [];
      const recording = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = new Request(input, init);
        const bytes = (await req.clone().arrayBuffer()).byteLength;
        calls.push({ method: req.method.toUpperCase(), bytes });
        return fetch(req);
      }) as typeof fetch;
      await uploadFile(upload, new Blob([X]), {
        contentType: PDF,
        resumeUrl: e.resumeUrl ?? undefined,
        retryDelaysMs: [],
        fetchImpl: recording,
      });
      expect(calls, label).toEqual([
        { method: 'HEAD', bytes: 0 },
        { method: 'PATCH', bytes: TAIL },
      ]);
      const back = await readObject(db(), { bucket: 'sources', path: sourceFile.storagePath });
      expect(sha(back ?? new Uint8Array()), label).toBe(sha(X));

      await waitForStorageClock(Number(claims.exp), { withinMs: 10_000 });
      const later = await fetch(shortUrl);
      expect(later.status, label).toBe(400);
      expect(await later.text(), label).toContain('InvalidJWT');
    }
  }, 120_000);
});
