// EZD-1702 on the local stack (AC-EZD-1702-1 "With the Defaults DXF limits set below the fixture, uploading it is
// refused before anything is stored, and the message names the limit (MB for size ...)"; vault/build/assumptions/
// EZD-1702.md Settled "Test numbers": a 1 MB limit and a 1.1 MB file, fixture choices). The start of a DXF upload
// reads the company's Defaults and refuses a file over the limit before its source_file row is written or an upload
// is signed. Other content types are not bound by it, and one company's limit never applies to another company.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  signIn,
  type Member,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { DxfTooLargeError, startSourceFileUpload, type SourceFileView } from './source-files';
import type { DbClient } from './objects';

const db = (s: Session) => s.serverDb as unknown as DbClient;
const MB = 1048576;
// The settled fixture: a 1.1 MB file against a 1 MB limit.
const FILE_BYTES = Math.round(1.1 * MB);

describe('EZD-1702 DXF size limit at upload start', () => {
  let tA = '';
  let tB = '';
  let pA = '';
  let pB = '';
  let a: Member;
  let b: Member;
  let sA: Session;
  let sB: Session;
  const started: SourceFileView[] = [];

  beforeAll(async () => {
    tA = await createTenant();
    tB = await createTenant();
    [pA] = await createProjects(tA, 1);
    [pB] = await createProjects(tB, 1);
    a = await createMember({ tenantId: tA, scope: 'all' });
    b = await createMember({ tenantId: tB, scope: 'all' });
    sA = await signIn(a.email);
    sB = await signIn(b.email);
    // Company A sets its Defaults below the fixture; company B keeps the starting values.
    const { error } = await adminDb()
      .from('tenant')
      .update({ defaults: { dxf_max_mb: 1 } })
      .eq('id', tA);
    if (error) throw error;
  }, 60000);

  afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  const start = (s: Session, m: Member, projectId: string, o: { name: string; contentType: string; size: number }) =>
    startSourceFileUpload(db(s), {
      projectId,
      kind: o.contentType === 'image/vnd.dxf' ? 'dxf' : 'pdf',
      originalName: o.name,
      contentType: o.contentType,
      size: o.size,
      uploadedBy: m.appUserId,
    });

  const rowsNamed = async (name: string) => {
    const { data, error } = await adminDb().from('source_file').select('id').eq('original_name', name);
    if (error) throw error;
    return data ?? [];
  };

  it('AC-EZD-1702-1 refuses a 1.1 MB DXF over a 1 MB limit before anything is stored, naming 1 MB', async () => {
    const name = `over-${randomUUID()}.dxf`;
    const refused = await start(sA, a, pA, { name, contentType: 'image/vnd.dxf', size: FILE_BYTES }).then(
      () => null,
      (e: unknown) => e,
    );
    expect(refused).toBeInstanceOf(DxfTooLargeError);
    expect(refused).toMatchObject({ code: 'dxf_too_large', limitMb: 1 });
    // Nothing stored: no source_file row (so no object path and no signed upload either).
    expect(await rowsNamed(name)).toEqual([]);
    const { data: objects } = await adminDb().storage.from('sources').list(`${tA}/${pA}`);
    expect(objects ?? []).toEqual([]);
  });

  it('lets a DXF of exactly the limit start', async () => {
    const r = await start(sA, a, pA, { name: `at-${randomUUID()}.dxf`, contentType: 'image/vnd.dxf', size: MB });
    started.push(r.sourceFile);
    expect(r.sourceFile.sizeBytes).toBe(MB);
  });

  it('does not bind other content types', async () => {
    const r = await start(sA, a, pA, {
      name: `plan-${randomUUID()}.pdf`,
      contentType: 'application/pdf',
      size: FILE_BYTES,
    });
    started.push(r.sourceFile);
    expect(r.sourceFile.sizeBytes).toBe(FILE_BYTES);
  });

  it("never applies one company's limit to another: B (starting value 50 MB) takes the same file", async () => {
    const r = await start(sB, b, pB, {
      name: `b-${randomUUID()}.dxf`,
      contentType: 'image/vnd.dxf',
      size: FILE_BYTES,
    });
    started.push(r.sourceFile);
    expect(r.sourceFile.projectId).toBe(pB);
  });

  it("refuses a DXF over 50 MB, the bucket cap that stays the hard ceiling (Q-0514)", async () => {
    const refused = await start(sB, b, pB, {
      name: `b-big-${randomUUID()}.dxf`,
      contentType: 'image/vnd.dxf',
      size: 50 * MB + 1,
    }).then(
      () => null,
      (e: unknown) => e,
    );
    // The bucket's own cap (SOURCE_MAX_BYTES, 50 MB) refuses it first, as invalid input; nothing is stored.
    expect(refused).toMatchObject({ code: 'invalid_input' });
  });
});
