// EZD-2112 on the local stack (AC-EZD-2112-1 "After Finish on the supplier PDF fixture, each accepted cabinet is a box
// in a cabinet run on its wall with the width, height and type its label gives (W3030 is a 30" wide, 30" tall wall
// cabinet; B24 a 24" base cabinet), and the status Existing or New it was reviewed as"; AC-EZD-2112-2 "A rejected
// cabinet writes nothing, and nothing is written before Finish; Finish stays one save and one undo step";
// AC-EZD-2112-3 "the cabinet schedule lists the imported codes"; AC-EZD-2112-4 "a member of one company cannot finish
// an import or write cabinets into another company's project"; CLAUDE.md rule 4).
// The fixture supplier-kitchen.pdf is read by the real import job (as import-supplier-pdf.db.test.ts); expected
// values come from fixtures/synthetic/supplier-kitchen.pdf.expected.json (B24 base 24 x 24 x 34 1/2, W3030 wall
// 30 x 12 x 30, one 60" wall) and the review has no New status, so imported boxes are Existing (06 W2 step 5).
// AC-EZD-2112-5 ("The gate passes.") is the gate itself, `node scripts/check.mjs`: its database step applies this
// ticket's migration and its test step runs this file and finish-cabinets.test.ts.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isCabinetRunOffWall, parseStoredObject, type ModelObject } from '@ezdraft/geometry';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { expectSafeToRunTwice } from '../../../test-harness/jobs/run-twice';
import { setPermissions } from '../../../test-harness/permissions/grant';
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
import { cabinetSchedule } from '../../lib/cabinets/cabinet-schedule';
import { uploadFile } from '../../lib/storage/upload';
import { completeSourceFileUpload, startSourceFileUpload, type DbClient } from '../storage';
import { finishImport } from './finish-import';
import { readImportReview, saveImportReview } from './review';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const FIXTURE = path.join(repo, 'fixtures/synthetic/supplier-kitchen.pdf');
const expected = JSON.parse(readFileSync(`${FIXTURE}.expected.json`, 'utf8')) as {
  wall: { lengthIn: number };
  runs: number;
  cabinets: { code: string; boxType: string; width: number; depth: number; height: number }[];
};
const db = (s: Session) => s.serverDb as unknown as DbClient;

type Row = { object_id: string; type: string; schema_version: number; data: unknown };

describe('EZD-2112 Finish import writes supplier cabinets', () => {
  let release: (() => Promise<void>) | undefined;
  const paths: string[] = [];
  let tA = '';
  let a: Member;
  let sA: Session;
  let sB: Session;
  let projectOfFile = '';

  /** Uploads the fixture to the project as a supplier PDF and runs the import job until its review is ready. */
  async function readyImport(projectId: string): Promise<string> {
    const bytes = new Uint8Array(readFileSync(FIXTURE));
    const { sourceFile, upload } = await startSourceFileUpload(db(sA), {
      projectId,
      kind: 'supplier_pdf',
      originalName: 'kitchen.pdf',
      contentType: 'application/pdf',
      size: bytes.length,
      supplierName: 'Cabinet Co',
      uploadedBy: a.appUserId,
    });
    paths.push(sourceFile.storagePath);
    await uploadFile(upload, new Blob([bytes]), { contentType: 'application/pdf' });
    const fileId = (await completeSourceFileUpload(db(sA), sourceFile.id)).id;
    const { data, error } = await adminDb()
      .from('job')
      .insert({
        tenant_id: tA,
        project_id: projectId,
        kind: 'import',
        payload: { sourceFileIds: [fileId] },
        max_attempts: 3,
      })
      .select('id')
      .single();
    if (error) throw error;
    const jobId = (data as { id: string }).id;
    await expectSafeToRunTwice('import', {
      payload: { sourceFileIds: [fileId] },
      job: { id: jobId, tenant_id: tA, project_id: projectId, kind: 'import' },
    });
    await adminDb().from('job').update({ status: 'done' }).eq('id', jobId);
    return jobId;
  }

  const objects = async (projectId: string): Promise<ModelObject[]> => {
    const { data, error } = await adminDb()
      .from('model_object')
      .select('object_id, type, schema_version, data')
      .eq('project_id', projectId)
      .eq('deleted', false);
    if (error) throw error;
    return (data as Row[]).flatMap((r) => {
      const p = parseStoredObject({
        id: r.object_id,
        type: r.type,
        schema_version: r.schema_version,
        data: r.data,
      });
      return p.ok ? [p.object] : [];
    });
  };
  const versionCount = async (projectId: string): Promise<number> => {
    const { count, error } = await adminDb()
      .from('model_version')
      .select('id', { count: 'exact', head: true })
      .eq('project_id', projectId);
    if (error) throw error;
    return count ?? 0;
  };

  /** Saves a decision for every item: cabinets by code (accepted unless named), everything else accepted. */
  async function decide(projectId: string, jobId: string, reject: readonly string[] = []) {
    const view = await readImportReview(db(sA), projectId, jobId);
    expect(view?.status).toBe('ready');
    await saveImportReview(db(sA), projectId, jobId, {
      mode: null,
      changes: view!.items.map((i) => ({
        item_id: i.id,
        decision:
          i.type === 'cabinet' && reject.includes(i.code)
            ? ('rejected' as const)
            : ('accepted' as const),
        fix: null,
      })),
    });
  }

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    [projectOfFile] = await createProjects(tA, 1);
    a = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, a.membershipId, [
      'view_projects',
      'edit_model',
      'upload_references',
      'see_company_costs',
    ]);
    sA = await signIn(a.email);
    const tB = await createTenant();
    const b = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tB, b.membershipId, [
      'view_projects',
      'edit_model',
      'upload_references',
      'see_company_costs',
    ]);
    sB = await signIn(b.email);
  }, 180_000);

  afterAll(async () => {
    try {
      if (paths.length > 0) await adminDb().storage.from('sources').remove(paths);
      if (tA) await adminDb().from('job').delete().eq('tenant_id', tA);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('AC-EZD-2112-1, -2, -3: Finish writes each accepted cabinet as an Existing box in a run on the wall, in one version', async () => {
    const jobId = await readyImport(projectOfFile);
    await decide(projectOfFile, jobId);
    // Nothing is written before Finish.
    const before = await objects(projectOfFile);
    expect(before.map((o) => o.type)).toEqual(['floor']);
    const floorId = before[0]!.id;
    const versionsBefore = await versionCount(projectOfFile);

    const result = await finishImport(db(sA), projectOfFile, jobId, a.appUserId);
    expect(result.status).toBe('finished');
    if (result.status !== 'finished') return;
    // One save: one new model version holding every object written.
    expect(await versionCount(projectOfFile)).toBe(versionsBefore + 1);
    expect(result.modelVersionId).toEqual(expect.any(String));

    const after = await objects(projectOfFile);
    const walls = after.filter((o) => o.type === 'wall');
    expect(walls).toHaveLength(1);
    const runs = after.flatMap((o) => (o.type === 'cabinet_run' ? [o] : []));
    const boxes = after.flatMap((o) => (o.type === 'cabinet_box' ? [o] : []));
    expect(boxes).toHaveLength(expected.cabinets.length);
    // One run on the wall, as the review read it (expected.json "runs").
    expect(runs).toHaveLength(expected.runs);
    expect(result.objectIds.sort()).toEqual(
      after
        .filter((o) => o.type !== 'floor')
        .map((o) => o.id)
        .sort(),
    );

    for (const want of expected.cabinets) {
      const got = boxes.find((b) => b.data.attributes.code === want.code);
      expect(got, want.code).toBeDefined();
      expect(got!.data.status).toBe('existing');
      expect(got!.data.level).toBe(floorId);
      expect(got!.data.attributes).toMatchObject({
        boxType: want.boxType,
        width: want.width,
        depth: want.depth,
        height: want.height,
      });
      const run = runs.find((r) =>
        [...r.data.attributes.base, ...r.data.attributes.upper].includes(got!.id),
      );
      expect(run, `${want.code} run`).toBeDefined();
      // Upper (W) boxes in the upper row, base boxes in the base row; the run stands on the imported wall.
      const row = want.boxType === 'wall' ? run!.data.attributes.upper : run!.data.attributes.base;
      expect(row).toContain(got!.id);
      expect(run!.data.geometry.hostWallId).toBe(walls[0]!.id);
      expect(isCabinetRunOffWall(run!, after)).toBe(false);
    }
    // W3030 30 x 30 wall cabinet and B24 24" base, as AC-1 names them.
    expect(boxes.find((b) => b.data.attributes.code === 'W3030')!.data.attributes).toMatchObject({
      boxType: 'wall',
      width: 30,
      height: 30,
    });
    expect(boxes.find((b) => b.data.attributes.code === 'B24')!.data.attributes).toMatchObject({
      boxType: 'base',
      width: 24,
    });
    expect(cabinetSchedule(after).map((r) => r.code)).toEqual(['B24', 'W3030']);
  });

  it('AC-EZD-2112-2: a rejected cabinet writes nothing', async () => {
    const [p] = await createProjects(tA, 1);
    const jobId = await readyImport(p!);
    await decide(p!, jobId, ['W3030']);
    expect((await finishImport(db(sA), p!, jobId, a.appUserId)).status).toBe('finished');
    const after = await objects(p!);
    const codes = after.flatMap((o) => (o.type === 'cabinet_box' ? [o.data.attributes.code] : []));
    expect(codes).toEqual(['B24']);
    // Only the run holding B24: no run for the rejected box.
    expect(after.filter((o) => o.type === 'cabinet_run')).toHaveLength(1);
  });

  it('AC-EZD-2112-4: another company cannot finish the import or write cabinets into this project', async () => {
    const [p] = await createProjects(tA, 1);
    const jobId = await readyImport(p!);
    await decide(p!, jobId);
    const before = await objects(p!);
    const versionsBefore = await versionCount(p!);

    // finishImport reads the review through B's client: RLS hides it.
    expect(
      (await finishImport(db(sB), p!, jobId, '00000000-0000-4000-8000-000000000000')).status,
    ).toBe('not_found');
    // A direct call with a crafted run and box is refused before anything is written.
    const level = before.find((o) => o.type === 'floor')!.id;
    const boxId = crypto.randomUUID();
    const direct = await db(sB).rpc('finish_import', {
      p_project: p!,
      p_job: jobId,
      p_objects: [
        {
          id: boxId,
          type: 'cabinet_box',
          schema_version: 1,
          data: {
            status: 'existing',
            level,
            attributes: {
              code: 'B24',
              boxType: 'base',
              width: 24,
              depth: 24,
              height: 34.5,
              faceLayout: 'drawer_door_1',
              hingeSide: 'left',
              finishedEnds: 'none',
              catalogItemId: null,
              finish: null,
            },
          },
        },
        {
          id: crypto.randomUUID(),
          type: 'cabinet_run',
          schema_version: 1,
          data: {
            geometry: { hostWallId: null, start: { x: 0, y: 0 }, axis: { x: 1, y: 0 } },
            level,
            attributes: { name: 'Run 1', base: [boxId], upper: [] },
          },
        },
      ],
    });
    expect(direct.error?.code).toBe('P0002');
    expect(await objects(p!)).toEqual(before);
    expect(await versionCount(p!)).toBe(versionsBefore);
    expect((await readImportReview(db(sA), p!, jobId))?.status).toBe('ready');
  });
});
