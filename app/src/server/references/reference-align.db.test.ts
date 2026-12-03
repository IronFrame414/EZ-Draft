// EZD-903 on the local stack (S11 Permissions "Upload reference ...: Upload references"; S11 Decisions 2;
// CLAUDE.md rule 4; vault/build/assumptions/EZD-903.md Settled "What two-point align is", "Who may align, lock,
// undo"): set_reference_alignment saves a reference's alignment and floor for a member with Upload references, and
// the files read returns them. A member without the switch is refused (42501); a member of another company can neither
// change nor read company A's alignment (P0002, and the read finds no row); a shape outside the check is 22023.
// Expected values: the worked example (rotation 90°, offset (100, 50), residual 0").
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  removeSeededReference,
  seedReadyReference,
  type SeededReference,
} from '../../../test-harness/reference/seed';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { setReferenceAlignment, type StoredAlignment } from './reference-align';
import { ReferenceReadFailure, referenceFiles } from './reference-read';

type Db = Parameters<typeof setReferenceAlignment>[0];
const db = (s: Session) => s.serverDb as unknown as Db;
const secret = () => adminDb() as unknown as Db;

const WORKED: StoredAlignment = {
  method: 'two_point',
  offset_x: 100,
  offset_y: 50,
  rotation_deg: 90,
  residual_in: 0,
};
const FLOOR = '00000000-0000-4000-8000-000000000002';

describe('EZD-903 set_reference_alignment', () => {
  let release: () => Promise<void>;
  let tA = '';
  let pA = '';
  let pOther = '';
  let uploader: Session;
  let viewer: Session;
  let outsider: Session;
  let seeded: SeededReference;

  const stored = async () =>
    (
      await harnessSql()<{ alignment: unknown; floor_id: string | null }[]>`
        select alignment, floor_id from public.reference_drawing where id = ${seeded.referenceId}::uuid`
    )[0];

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    [pA, pOther] = await createProjects(tA, 2);
    const up = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, up.membershipId, ['view_projects', 'upload_references']);
    uploader = await signIn(up.email);
    const view = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, view.membershipId, ['view_projects', 'edit_model']);
    viewer = await signIn(view.email);
    const tB = await createTenant();
    await createProjects(tB, 1);
    const out = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tB, out.membershipId, ['view_projects', 'upload_references']);
    outsider = await signIn(out.email);
    seeded = await seedReadyReference(adminDb(), { tenantId: tA, projectId: pA });
  }, 180000);

  afterAll(async () => {
    try {
      if (seeded) await removeSeededReference(adminDb(), seeded);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('EZD-903 a member with Upload references saves the alignment and floor; the files read returns them', async () => {
    expect(
      await setReferenceAlignment(db(uploader), pA, seeded.referenceId, WORKED, FLOOR),
    ).toEqual({
      ok: true,
    });
    expect(await stored()).toEqual({ alignment: WORKED, floor_id: FLOOR });
    const files = await referenceFiles(db(uploader), secret(), pA, seeded.referenceId);
    expect(files.alignment).toEqual(WORKED);
    expect(files.floorId).toBe(FLOOR);
    // Clearing goes back to "Not aligned" on any floor.
    expect(await setReferenceAlignment(db(uploader), pA, seeded.referenceId, null, null)).toEqual({
      ok: true,
    });
    expect(await stored()).toEqual({ alignment: null, floor_id: null });
    await setReferenceAlignment(db(uploader), pA, seeded.referenceId, WORKED, FLOOR);
  });

  it('EZD-903 refuses a member without Upload references, and a shape outside the check', async () => {
    const other = { ...WORKED, offset_x: 1 };
    expect(await setReferenceAlignment(db(viewer), pA, seeded.referenceId, other, null)).toEqual({
      ok: false,
      code: 'permission_denied',
    });
    expect(
      await setReferenceAlignment(
        db(uploader),
        pA,
        seeded.referenceId,
        { ...WORKED, rotation_deg: 270 },
        null,
      ),
    ).toEqual({ ok: false, code: 'invalid_input' });
    expect(
      await setReferenceAlignment(
        db(uploader),
        pA,
        seeded.referenceId,
        { ...WORKED, extra: 1 } as unknown as StoredAlignment,
        null,
      ),
    ).toEqual({ ok: false, code: 'invalid_input' });
    // The wrong project for this reference is not found.
    expect(
      await setReferenceAlignment(db(uploader), pOther, seeded.referenceId, other, null),
    ).toEqual({
      ok: false,
      code: 'reference_not_found',
    });
    expect(await stored()).toEqual({ alignment: WORKED, floor_id: FLOOR });
  });

  it('EZD-903 another company can neither change nor read the alignment (CLAUDE.md rule 4)', async () => {
    expect(
      await setReferenceAlignment(
        db(outsider),
        pA,
        seeded.referenceId,
        { ...WORKED, offset_x: 7 },
        null,
      ),
    ).toEqual({ ok: false, code: 'reference_not_found' });
    expect(await stored()).toEqual({ alignment: WORKED, floor_id: FLOOR });
    const read = await db(outsider)
      .from('reference_drawing')
      .select('alignment, floor_id')
      .eq('id', seeded.referenceId);
    expect(read.error).toBeNull();
    expect(read.data).toEqual([]);
    await expect(
      referenceFiles(db(outsider), secret(), pA, seeded.referenceId),
    ).rejects.toBeInstanceOf(ReferenceReadFailure);
    // A direct update by a member is still refused by RLS (no write policy): nothing changes.
    await db(uploader)
      .from('reference_drawing')
      .update({ alignment: null } as never)
      .eq('id', seeded.referenceId);
    expect(await stored()).toEqual({ alignment: WORKED, floor_id: FLOOR });
  });
});
