// EZD-296 T1-T6 (vault/plans/EZD-296.md section 4; AC-EZD-296-1, AC-EZD-296-2). Expected values: build step 1 (the
// migration sets `sources` to file_size_limit 52428800 and the six types of L), D1-D4, R-052. Every call goes through
// the member's gated serverDb, except T4's over-limit put (EZD-2096: straight to the Storage service, same token).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  GATE_HEADER,
  gateSecret,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import {
  overLimitBody,
  putWithDeclaredLength,
  storageContainer,
  storagePipe,
} from '../../../test-harness/storage/over-limit-stream';
import { SOURCE_CONTENT_TYPES, SOURCE_MAX_BYTES } from '../../lib/storage/source-file-kinds';
import { kindOptions } from '../../lib/imports/upload-files';
import { uploadFile, UploadError } from '../../lib/storage/upload';
import {
  completeSourceFileUpload,
  startSourceFileUpload,
  StorageError,
  type DbClient,
} from './index';

const L = [
  'image/vnd.dxf',
  'model/gltf-binary',
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/heic',
];
const N = 52428800;

const db = (s: Session) => s.serverDb as unknown as DbClient;

async function caught(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('expected a rejection');
}

async function expectStorageCode(p: Promise<unknown>, code: string, label?: string) {
  const err = await caught(p);
  expect(err, label).toBeInstanceOf(StorageError);
  expect((err as StorageError).code, label).toBe(code);
}

describe('EZD-296 sources bucket limits', () => {
  let t = '';
  let p = '';
  let appUserId = '';
  let s: Session;
  const uploaded: string[] = [];

  beforeAll(async () => {
    t = await createTenant();
    [p] = await createProjects(t, 1);
    const member = await createMember({ tenantId: t, scope: 'all' });
    appUserId = member.appUserId;
    s = await signIn(member.email);
  }, 180000);

  afterAll(async () => {
    await adminDb().storage.from('sources').remove(uploaded);
    await cleanup();
    await closeHarness();
  });

  const objectExists = async (path: string) => {
    const slash = path.lastIndexOf('/');
    const name = path.slice(slash + 1);
    const { data, error } = await adminDb()
      .storage.from('sources')
      .list(path.slice(0, slash), { search: name });
    expect(error).toBeNull();
    return (data ?? []).some((o) => o.name === name);
  };

  const pending = async () => {
    const started = await startSourceFileUpload(db(s), {
      projectId: p,
      kind: 'pdf',
      originalName: 'plan.pdf',
      contentType: 'application/pdf',
      size: 100,
      uploadedBy: appUserId,
    });
    uploaded.push(started.sourceFile.storagePath);
    return started;
  };

  const directPut = (
    path: string,
    bytes: Uint8Array | ReadableStream<Uint8Array>,
    contentType: string,
  ) => s.serverDb.storage.from('sources').upload(path, bytes, { contentType });

  const rowCount = async () => {
    const { count, error } = await adminDb()
      .from('source_file')
      .select('id', { count: 'exact', head: true })
      .eq('project_id', p);
    expect(error).toBeNull();
    return count;
  };

  it('T1 bucket row holds the size limit and the six types', async () => {
    const rows = await harnessSql()`
      select file_size_limit, allowed_mime_types from storage.buckets where id = 'sources'`;
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].file_size_limit)).toBe(N);
    expect(Number(rows[0].file_size_limit)).toBe(SOURCE_MAX_BYTES);
    expect(rows[0].allowed_mime_types).toEqual(L);
    expect(rows[0].allowed_mime_types).toEqual([...SOURCE_CONTENT_TYPES]);
  }, 120000);

  it('T2 a direct put with a wrong type is refused, the right type is accepted', async () => {
    const { sourceFile } = await pending();
    const path = sourceFile.storagePath;
    const bytes = new Uint8Array(100).fill(0x61);
    for (const type of [
      'text/html',
      'image/svg+xml',
      'text/html; charset=utf-8',
      'application/octet-stream',
    ]) {
      const res = await directPut(path, bytes, type);
      expect(res.error, type).not.toBeNull();
      expect(await objectExists(path), type).toBe(false);
    }
    const control = await directPut(path, bytes, 'application/pdf');
    expect(control.error).toBeNull();
    expect(await objectExists(path)).toBe(true);
  }, 120000);

  it('T3 a resumable upload with a wrong type is rejected, the right type completes', async () => {
    const { sourceFile, upload } = await pending();
    const bytes = new Uint8Array(100).fill(0x61);
    const err = await caught(uploadFile(upload, new Blob([bytes]), { contentType: 'text/html' }));
    expect(err).toBeInstanceOf(UploadError);
    expect((err as UploadError).code).toBe('upload_rejected');
    expect(await objectExists(sourceFile.storagePath)).toBe(false);

    await uploadFile(upload, new Blob([bytes]), { contentType: 'application/pdf' });
    const done = await completeSourceFileUpload(db(s), sourceFile.id);
    expect(done.uploadedAt).not.toBeNull();
  }, 120000);

  // EZD-2096 (AC-EZD-2096-1): the over-limit put goes to the lane's Storage service itself with the member's token
  // and declares its length (52,428,801 bytes). The lane's API gateway took in every byte before passing the
  // request on (EZD-2054), so all 50 MB crossed Docker on every run; Storage refuses on the declared length
  // before it reads the body.
  // EZD-2017: the file goes out as a stream that stops once Storage has answered, not as 50 MB held in memory.
  const overLimitPut = async (path: string) => {
    const body = overLimitBody(N + 1);
    const answer = await putWithDeclaredLength(
      storagePipe(storageContainer(process.env.NEXT_PUBLIC_SUPABASE_URL as string)),
      {
        path: `/object/sources/${path}`,
        declaredBytes: N + 1,
        headers: {
          Authorization: `Bearer ${s.accessToken}`,
          [GATE_HEADER]: gateSecret(),
          'Content-Type': 'application/pdf',
        },
      },
      body,
      // EZD-2157: the body waits for Storage's answer to the head (at most 30 s, then it goes out as before), so
      // a slow answer on a loaded Mac no longer loses the refusal behind megabytes of unread body.
      { headFirstMs: 30000 },
    );
    return { answer, sent: body.sent() };
  };

  // T4's steps, once: refused over the limit, no object left, a small put stored.
  const overLimitRound = async (label: string) => {
    const { sourceFile } = await pending();
    const path = sourceFile.storagePath;
    const big = await overLimitPut(path);
    // Storage's size refusal (storage-api ERRORS.EntityTooLarge: 413, "Payload too large"), not any other refusal.
    expect(big.answer.json(), label).toMatchObject({
      statusCode: '413',
      error: 'Payload too large',
    });
    // Only a small part of the body was handed over by the time Storage answered: under a quarter (13,107,200).
    expect(big.sent, label).toBeLessThan(13107200);
    expect(await objectExists(path), label).toBe(false);

    const control = await directPut(path, new Uint8Array(100).fill(0x61), 'application/pdf');
    expect(control.error, label).toBeNull();
    expect(await objectExists(path), label).toBe(true);
  };

  // AC-EZD-2054-3, AC-EZD-2096-2: T4 keeps what it checks (refused over the limit and no object left, the small
  // put stored) with no wait or retry and the same 120 s limit; only the sent-bytes expectation changed, from all
  // 52,428,801 bytes to a small part of them.
  it('T4 a direct put over the size limit is refused, a small one is accepted', async () => {
    await overLimitRound('T4');
  }, 120000);

  // AC-EZD-2096-3: T4's steps hold 10 times in a row. The gate runs this file while the other lanes' gates run
  // on the same Mac, which is the condition the 120 s timeouts came from.
  // AC-EZD-2096-4 (the gate passes): the gate's test stage (scripts/check.mjs) runs this file, so a put that again
  // pushed the whole body, or a refusal that was not the size refusal, turns the gate red.
  it('T4b AC-EZD-2096-3 the over-limit put is refused 10 times in a row', async () => {
    for (let round = 1; round <= 10; round += 1) {
      await overLimitRound(`round ${round}`);
    }
  }, 120000);

  it('T5 start refuses a wrong type or size and writes no row', async () => {
    const before = await rowCount();
    const input = {
      projectId: p,
      kind: 'pdf' as const,
      originalName: 'plan.pdf',
      contentType: 'application/pdf',
      size: 100,
      uploadedBy: appUserId,
    };
    await expectStorageCode(
      startSourceFileUpload(db(s), { ...input, contentType: 'text/html' }),
      'invalid_input',
      'text/html',
    );
    await expectStorageCode(
      startSourceFileUpload(db(s), { ...input, contentType: 'image/svg+xml' }),
      'invalid_input',
      'svg',
    );
    await expectStorageCode(
      startSourceFileUpload(db(s), { ...input, size: 52428801 }),
      'invalid_input',
      'size',
    );
    expect(await rowCount()).toBe(before);

    const ok = await startSourceFileUpload(db(s), {
      ...input,
      size: 52428800,
      contentType: 'APPLICATION/PDF',
    });
    uploaded.push(ok.sourceFile.storagePath);
    expect(ok.sourceFile.contentType).toBe('application/pdf');
    expect(ok.sourceFile.sizeBytes).toBe(52428800);
  }, 120000);

  it('T6 each type of the list is accepted end to end', async () => {
    for (const type of L) {
      const { sourceFile, upload } = await startSourceFileUpload(db(s), {
        projectId: p,
        // EZD-301 (Q-0517): a kind that takes this type.
        kind: kindOptions(type as (typeof SOURCE_CONTENT_TYPES)[number])[0],
        originalName: 'f',
        contentType: type,
        size: 16,
        uploadedBy: appUserId,
      });
      uploaded.push(sourceFile.storagePath);
      await uploadFile(upload, new Blob([new Uint8Array(16).fill(0x61)]), { contentType: type });
      const done = await completeSourceFileUpload(db(s), sourceFile.id);
      expect(done.uploadedAt, type).not.toBeNull();
      expect(done.contentType, type).toBe(type);
      expect(await objectExists(sourceFile.storagePath), type).toBe(true);
    }
  }, 120000);
});
