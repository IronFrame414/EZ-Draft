// EZD-3153 on the local stack (AC-EZD-3153-1, -3, -4). Confirm on a layout import (source kind layout, EZD-3152)
// writes the layout as model objects in one save: the 120 in. x 96 in. rectangle with one door (its top and right
// sides written 10' and 8') becomes four walls 4 1/2 in. thick and 96 in. high, one door on its wall and one room of
// 80.0 SF (120 x 96 / 144), all Existing, under one new model version. Confirming twice, at once or one after the
// other (a retry after a dropped connection), writes the walls once and the session reads finished. A member without
// Edit model cannot confirm, and the plan image is still the project's underlay after the import.
import { randomUUID } from 'node:crypto';
import { roomAreaTenthsSqFt, type Point } from '@ezdraft/geometry';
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
import { layoutItems } from '../../lib/imports/layout-review';
import {
  completeSourceFileUpload,
  listProjectPdfs,
  startSourceFileUpload,
  type DbClient,
} from '../storage';
import { uploadFile } from '../../lib/storage/upload';
import { finishImport, ImportCloseError } from './finish-import';
import { readImportReview } from './review';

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
  ],
});

type Row = { object_id: string; type: string; data: Record<string, unknown> };

describe('EZD-3153 Confirm writes the layout to the model', () => {
  let release: (() => Promise<void>) | undefined;
  let tA = '';
  let projects: string[] = [];
  let a: Member;
  let sA: Session;
  let sViewer: Session;
  const sourceFiles = new Map<string, string>();
  const paths: string[] = [];

  async function layoutJob(project: string): Promise<string> {
    const { data, error } = await adminDb()
      .from('job')
      .insert({
        tenant_id: tA,
        project_id: project,
        kind: 'import',
        payload: { sourceFileIds: [sourceFiles.get(project)!] },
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
    const s = await adminDb()
      .from('import_session')
      .insert({
        tenant_id: tA,
        project_id: project,
        source_file_id: sourceFiles.get(project)!,
        job_id: id,
        source_kind: 'layout',
        status: 'ready',
        items: ITEMS,
        summary: { walls: 4, openings: 1, rooms: 0 },
      });
    if (s.error) throw s.error;
    return id;
  }

  const objects = async (project: string): Promise<Row[]> => {
    const rows = await harnessSql()`select object_id, type, data from public.model_object
      where project_id = ${project}::uuid and deleted = false order by object_id`;
    return [...rows] as unknown as Row[];
  };
  const versions = async (project: string): Promise<number> => {
    const rows = await harnessSql()`select count(*)::int as n from public.model_version
      where project_id = ${project}::uuid`;
    return (rows[0] as { n: number }).n;
  };
  const sessionStatus = async (job: string) =>
    (await adminDb().from('import_session').select('status').eq('job_id', job)).data;

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    projects = await createProjects(tA, 4);
    a = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, a.membershipId, ['view_projects', 'edit_model']);
    sA = await signIn(a.email);
    const viewer = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, viewer.membershipId, ['view_projects']);
    sViewer = await signIn(viewer.email);
    for (const project of projects) {
      const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
      const { sourceFile, upload } = await startSourceFileUpload(db(sA), {
        projectId: project,
        kind: 'plan_image',
        originalName: 'kitchen-sketch.png',
        contentType: 'image/png',
        size: bytes.length,
        uploadedBy: a.appUserId,
      });
      paths.push(sourceFile.storagePath);
      // The upload finished: the plan image is the project's underlay (EZD-3073).
      await uploadFile(upload, new Blob([bytes]), { contentType: 'image/png' });
      await completeSourceFileUpload(db(sA), sourceFile.id);
      sourceFiles.set(project, sourceFile.id);
    }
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

  it('AC-EZD-3153-1: four walls 4 1/2" x 96", one door on its wall and one 80.0 SF room, all Existing, in one save', async () => {
    const project = projects[0]!;
    const job = await layoutJob(project);
    const before = await objects(project);
    expect(before.map((o) => o.type)).toEqual(['floor']);
    const floor = before[0]!.object_id;
    const versionsBefore = await versions(project);

    const result = await finishImport(db(sA), project, job, a.appUserId);
    expect(result.status).toBe('finished');
    if (result.status !== 'finished') return;
    expect(result.imported).toEqual({ walls: 4, windows: 0, doors: 1, rooms: 1 });
    expect(typeof result.modelVersionId).toBe('string');
    // One save: one new model version.
    expect(await versions(project)).toBe(versionsBefore + 1);

    const after = (await objects(project)).filter((o) => o.type !== 'floor');
    const walls = after.filter((o) => o.type === 'wall');
    const openings = after.filter((o) => o.type === 'opening');
    const rooms = after.filter((o) => o.type === 'room');
    expect(walls).toHaveLength(4);
    expect(openings).toHaveLength(1);
    expect(rooms).toHaveLength(1);
    expect(after).toHaveLength(6);
    for (const w of walls) {
      const attrs = w.data.attributes as { thickness: number; height: number };
      expect(attrs.thickness).toBe(4.5);
      expect(attrs.height).toBe(96);
    }
    const door = openings[0]!.data as {
      attributes: { kind: string };
      geometry: { hostWallId: string; offset: number };
    };
    expect(door.attributes.kind).toBe('door');
    expect(walls.map((w) => w.object_id)).toContain(door.geometry.hostWallId);
    expect(door.geometry.offset).toBe(60);
    const room = rooms[0]!.data as { geometry: { boundary: Point[] } };
    expect(roomAreaTenthsSqFt(room.geometry.boundary)).toBe(80);
    for (const o of after) {
      expect(o.data.status).toBe('existing');
      expect(o.data.level).toBe(floor);
    }
    expect(await sessionStatus(job)).toEqual([{ status: 'finished' }]);
  });

  it('AC-EZD-3153-3: a second Confirm (a retry after a dropped connection) writes nothing and the import reads finished', async () => {
    const project = projects[1]!;
    const job = await layoutJob(project);
    expect((await finishImport(db(sA), project, job, a.appUserId)).status).toBe('finished');
    const once = await objects(project);
    const versionsOnce = await versions(project);
    expect((await finishImport(db(sA), project, job, a.appUserId)).status).toBe('closed');
    expect(await objects(project)).toEqual(once);
    expect(await versions(project)).toBe(versionsOnce);
    expect(once.filter((o) => o.type === 'wall')).toHaveLength(4);
    expect(await sessionStatus(job)).toEqual([{ status: 'finished' }]);
    expect((await readImportReview(db(sA), project, job))?.status).toBe('finished');
  });

  it('AC-EZD-3153-3: two Confirms at once write the walls once', async () => {
    const project = projects[2]!;
    const job = await layoutJob(project);
    const results = await Promise.all([
      finishImport(db(sA), project, job, a.appUserId),
      finishImport(db(sA), project, job, a.appUserId),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(['closed', 'finished']);
    const after = await objects(project);
    expect(after.filter((o) => o.type === 'wall')).toHaveLength(4);
    expect(after.filter((o) => o.type === 'opening')).toHaveLength(1);
    expect(after.filter((o) => o.type === 'room')).toHaveLength(1);
    expect(await sessionStatus(job)).toEqual([{ status: 'finished' }]);
  });

  it('an import holding a layout and other items is not written as a layout', async () => {
    const project = projects[0]!;
    const job = await layoutJob(project);
    const pdf = randomUUID();
    const file = await adminDb()
      .from('source_file')
      .insert({
        id: pdf,
        tenant_id: tA,
        project_id: project,
        kind: 'pdf',
        storage_path: `${tA}/${project}/${pdf}`,
        original_name: 'plan.pdf',
        content_type: 'application/pdf',
        size_bytes: 10,
      });
    if (file.error) throw file.error;
    const other = await adminDb()
      .from('import_session')
      .insert({
        tenant_id: tA,
        project_id: project,
        source_file_id: pdf,
        job_id: job,
        source_kind: 'scan',
        status: 'ready',
        items: [
          {
            id: 'x1',
            type: 'wall',
            number: 1,
            side: 'north',
            confidence: 95,
            geometry: { start: { x: 0, y: 0 }, end: { x: 60, y: 0 } },
            thickness: 4.5,
          },
        ],
        summary: { walls: 1, openings: 0, rooms: 0 },
      });
    if (other.error) throw other.error;
    const before = await objects(project);
    expect((await finishImport(db(sA), project, job, a.appUserId)).status).toBe('invalid');
    expect(await objects(project)).toEqual(before);
    expect((await sessionStatus(job))?.map((r) => r.status)).toEqual(['ready', 'ready']);
  });

  it('AC-EZD-3153-4: a member without Edit model cannot confirm; the plan image stays the underlay after the import', async () => {
    const project = projects[3]!;
    const job = await layoutJob(project);
    const before = await objects(project);
    await expect(finishImport(db(sViewer), project, job, a.appUserId)).rejects.toEqual(
      new ImportCloseError('permission_denied'),
    );
    expect(await objects(project)).toEqual(before);
    expect(await sessionStatus(job)).toEqual([{ status: 'ready' }]);

    expect((await finishImport(db(sA), project, job, a.appUserId)).status).toBe('finished');
    const underlay = await listProjectPdfs(db(sA), project);
    expect(underlay.map((f) => f.id)).toEqual([sourceFiles.get(project)]);
  });
});
