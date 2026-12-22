// EZD-3152 on the local stack (AC-EZD-3152-1, -3, -4; CLAUDE.md rule 4). A layout import (source kind layout, a plan
// image read by the sketch read) holds the read's items; the reviewer's corrections are saved per item and read back
// after a reload; nothing reaches the model before Confirm (EZD-3153): a finish of the layout answers unresolved and
// writes no object; Cancel leaves the model as it was and marks the session cancelled. A member of company B cannot
// read or change company A's layout session or its saved corrections. Items: the conflicting rectangle of EZD-3151
// (opposite sides written 10' and 9'), with its 8' side written.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Member,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { layoutItems, solveLayoutReview } from '../../lib/imports/layout-review';
import { startSourceFileUpload, type DbClient } from '../storage';
import { cancelImport } from './cancel-import';
import { finishImport, ImportCloseError } from './finish-import';
import { readImportReview, ReviewSaveError, saveImportReview } from './review';

const db = (s: Session) => s.serverDb as unknown as DbClient;

const ITEMS = layoutItems({
  corners: [
    { id: 'a', x: 0, y: 0 },
    { id: 'b', x: 100, y: 0 },
    { id: 'c', x: 100, y: 80 },
    { id: 'd', x: 0, y: 80 },
  ],
  walls: [
    { id: 'top', from: 'a', to: 'b' },
    { id: 'right', from: 'b', to: 'c' },
    { id: 'bottom', from: 'c', to: 'd' },
    { id: 'left', from: 'd', to: 'a' },
  ],
  openings: [{ kind: 'door', wall: 'top', at: 0.5, widthText: null, widthIn: null }],
  dimensions: [
    { text: "10'", inches: 120, measures: { wall: 'top' } },
    { text: "8'", inches: 96, measures: { wall: 'right' } },
    { text: "9'", inches: 108, measures: { wall: 'bottom' } },
  ],
});

describe('EZD-3152 layout import review', () => {
  let release: (() => Promise<void>) | undefined;
  let tA = '';
  let pA = '';
  let a: Member;
  let sA: Session;
  let sB: Session;
  let sourceFileId = '';

  async function layoutJob(): Promise<string> {
    const { data, error } = await adminDb()
      .from('job')
      .insert({
        tenant_id: tA,
        project_id: pA,
        kind: 'import',
        payload: { sourceFileIds: [sourceFileId] },
        status: 'done',
        max_attempts: 3,
        run_after: '2099-01-01T00:00:00Z',
        created_by: a.appUserId,
        finished_at: new Date().toISOString(),
      })
      .select('id')
      .single();
    if (error) throw error;
    const id = (data as { id: string }).id;
    const s = await adminDb().from('import_session').insert({
      tenant_id: tA,
      project_id: pA,
      source_file_id: sourceFileId,
      job_id: id,
      source_kind: 'layout',
      status: 'ready',
      items: ITEMS,
      summary: { walls: 4, openings: 1, rooms: 0 },
    });
    if (s.error) throw s.error;
    return id;
  }

  const snapshot = async () => {
    const sql = harnessSql();
    const objects = await sql`select object_id, type, data, updated_seq, deleted, updated_at
      from public.model_object where project_id = ${pA}::uuid order by object_id`;
    const versions = await sql`select id, model_json from public.model_version
      where project_id = ${pA}::uuid order by id`;
    return { objects: [...objects], versions: [...versions] };
  };

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    [pA] = await createProjects(tA, 1);
    a = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, a.membershipId, ['view_projects', 'edit_model']);
    sA = await signIn(a.email);
    const tB = await createTenant();
    const b = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tB, b.membershipId, ['view_projects', 'edit_model']);
    sB = await signIn(b.email);
    const { sourceFile } = await startSourceFileUpload(db(sA), {
      projectId: pA,
      kind: 'plan_image',
      originalName: 'kitchen-sketch.png',
      contentType: 'image/png',
      size: 10,
      uploadedBy: a.appUserId,
    });
    sourceFileId = sourceFile.id;
  }, 180_000);

  afterAll(async () => {
    try {
      if (tA) await adminDb().from('job').delete().eq('tenant_id', tA);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('AC-EZD-3152-1, -3: the review reads the layout; saved corrections come back after a reload and solve it', async () => {
    const job = await layoutJob();
    const first = await readImportReview(db(sA), pA, job);
    expect(first?.status).toBe('ready');
    expect(first?.items).toEqual([]);
    expect(first?.layout?.items).toEqual(ITEMS);
    expect(first?.layout?.corrections).toEqual({});
    expect(solveLayoutReview(first!.layout!.items, {}).unresolved).toEqual([
      { kind: 'conflict', walls: ['w1', 'w3'], dimensions: ["10'", "9'"] },
    ]);

    expect(
      await saveImportReview(db(sA), pA, job, {
        mode: null,
        changes: [
          { item_id: 'w3', decision: null, fix: { lengthIn: 120, text: "10'" } },
          { item_id: 'o1', decision: null, fix: { kind: 'window' } },
        ],
      }),
    ).toBe('saved');

    // A reload reads the same corrections, and the layout solves with nothing left to resolve.
    const again = await readImportReview(db(sA), pA, job);
    expect(again?.layout?.corrections).toEqual({
      w3: { deleted: false, fix: { lengthIn: 120, text: "10'" } },
      o1: { deleted: false, fix: { kind: 'window' } },
    });
    const solved = solveLayoutReview(again!.layout!.items, again!.layout!.corrections);
    expect(solved.unresolved).toEqual([]);
    expect(solved.solved.openings.map((o) => o.kind)).toEqual(['window']);

    // Deleting the door and then undoing it back is saved too.
    await saveImportReview(db(sA), pA, job, {
      mode: null,
      changes: [{ item_id: 'o1', decision: 'rejected', fix: null }],
    });
    expect((await readImportReview(db(sA), pA, job))?.layout?.corrections.o1).toEqual({
      deleted: true,
      fix: null,
    });
  });

  it('nothing reaches the model before Confirm: a finish of the layout answers unresolved and writes nothing', async () => {
    const job = await layoutJob();
    await saveImportReview(db(sA), pA, job, {
      mode: null,
      changes: [{ item_id: 'w3', decision: null, fix: { lengthIn: 120, text: "10'" } }],
    });
    const before = await snapshot();
    expect((await finishImport(db(sA), pA, job, a.appUserId)).status).toBe('unresolved');
    expect(await snapshot()).toEqual(before);
    const sessions = await adminDb().from('import_session').select('status').eq('job_id', job);
    expect(sessions.data).toEqual([{ status: 'ready' }]);
  });

  it('AC-EZD-3152-3: Cancel leaves the model with no new object and marks the session cancelled', async () => {
    const job = await layoutJob();
    await saveImportReview(db(sA), pA, job, {
      mode: null,
      changes: [{ item_id: 'w4', decision: 'rejected', fix: null }],
    });
    const before = await snapshot();
    expect(await cancelImport(db(sA), pA, job)).toEqual({ status: 'cancelled', tenantId: tA });
    expect(await snapshot()).toEqual(before);
    const sessions = await adminDb().from('import_session').select('status').eq('job_id', job);
    expect(sessions.data).toEqual([{ status: 'cancelled' }]);
    expect((await readImportReview(db(sA), pA, job))?.status).toBe('cancelled');
  });

  it("AC-EZD-3152-4: company B cannot read or change company A's layout session or its corrections", async () => {
    const job = await layoutJob();
    await saveImportReview(db(sA), pA, job, {
      mode: null,
      changes: [{ item_id: 'w3', decision: null, fix: { lengthIn: 120, text: "10'" } }],
    });

    // Reads: no session, no saved correction, no review.
    const session = await sB.serverDb.from('import_session').select('id').eq('job_id', job);
    expect(session.error).toBeNull();
    expect(session.data).toEqual([]);
    const rows = await sB.serverDb.from('import_review_item').select('id').eq('job_id', job);
    expect(rows.error).toBeNull();
    expect(rows.data).toEqual([]);
    expect(await readImportReview(db(sB), pA, job)).toBeNull();

    // Writes: the save and Cancel refuse it, and direct writes change no row.
    await expect(
      saveImportReview(db(sB), pA, job, {
        mode: null,
        changes: [{ item_id: 'w3', decision: 'rejected', fix: null }],
      }),
    ).rejects.toEqual(new ReviewSaveError('not_found'));
    await expect(cancelImport(db(sB), pA, job)).rejects.toEqual(new ImportCloseError('not_found'));
    const upd = await sB.serverDb
      .from('import_session')
      .update({ status: 'cancelled' })
      .eq('job_id', job)
      .select('id');
    expect(upd.data ?? []).toEqual([]);
    const del = await sB.serverDb.from('import_review_item').delete().eq('job_id', job).select('id');
    expect(del.data ?? []).toEqual([]);
    const ins = await sB.serverDb.from('import_review_item').insert({
      tenant_id: tA,
      project_id: pA,
      job_id: job,
      item_id: 'w1',
      decision: 'rejected',
    });
    expect(ins.error).not.toBeNull();

    // A's session and correction are as A left them.
    const sessions = await adminDb().from('import_session').select('status').eq('job_id', job);
    expect(sessions.data).toEqual([{ status: 'ready' }]);
    const kept = await adminDb()
      .from('import_review_item')
      .select('item_id, decision, fix')
      .eq('job_id', job);
    expect(kept.data).toEqual([
      { item_id: 'w3', decision: null, fix: { lengthIn: 120, text: "10'" } },
    ]);
  });
});
