// EZD-302 on the local stack (phase-03 EZD-302 "write import_session items; runs as a background job and emits
// import.ready"; 03c import_session; CLAUDE.md rule 4). Expected values: the synthetic room's 4 walls, 1 door,
// 1 window and 1 room (fixtures/synthetic/room-12x10.dxf.expected.json `semantic`, `roomPolygon`); source_kind
// `scan` for a Polycam scan (03c); a GLB is not this job's (EZD-303); a file the parser cannot read gives a failed
// session with a stable code (S02 States Error). One company cannot read or change another's sessions.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { holdJobQueueShared } from '../../../../test-harness/jobs/queue-lock';
import { expectSafeToRunTwice } from '../../../../test-harness/jobs/run-twice';
import { describeTenantIsolation } from '../../../../test-harness/rls/isolation';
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
} from '../../../../test-harness/rls/fixtures';
import { uploadFile } from '../../../lib/storage/upload';
import type { SourceFileKind } from '../../../lib/storage/source-file-kinds';
import {
  completeSourceFileUpload,
  startSourceFileUpload,
  type DbClient,
  type SourceFileView,
} from '../../storage';

const emitted = vi.hoisted(() => [] as Array<{ name: string; payload: unknown }>);
vi.mock('../../events', async (orig) => {
  const real = await orig<typeof import('../../events')>();
  return {
    ...real,
    emit: vi.fn(async (name: string, payload: unknown, ctx: unknown) => {
      emitted.push({ name, payload });
      return real.emit(name as never, payload as never, ctx as never);
    }),
  };
});

const repo = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  '..',
  '..',
);
const CLEAN = path.join(repo, 'fixtures/synthetic/room-12x10.dxf');
const expected = JSON.parse(readFileSync(`${CLEAN}.expected.json`, 'utf8'));
const db = (s: Session) => s.serverDb as unknown as DbClient;

// This file leaves due job rows in the queue, so it holds the shared job-queue lock for its whole run
// (test-harness/jobs/README.md): the unscoped sweep tests then never claim them.
let releaseJobQueue: (() => Promise<void>) | undefined;
beforeAll(async () => {
  releaseJobQueue = await holdJobQueueShared();
}, 180000);
afterAll(async () => {
  await releaseJobQueue?.();
});

describe('EZD-302 import job', () => {
  const paths: string[] = [];
  let tA = '';
  let pA = '';
  let a: Member;
  let sA: Session;
  let dxf: SourceFileView;
  let glb: SourceFileView;
  let broken: SourceFileView;

  async function send(
    kind: SourceFileKind,
    contentType: string,
    name: string,
    bytes: Uint8Array<ArrayBuffer>,
  ): Promise<SourceFileView> {
    const { sourceFile, upload } = await startSourceFileUpload(db(sA), {
      projectId: pA,
      kind,
      originalName: name,
      contentType,
      size: bytes.length,
      uploadedBy: a.appUserId,
    });
    paths.push(sourceFile.storagePath);
    await uploadFile(upload, new Blob([bytes]), { contentType });
    return completeSourceFileUpload(db(sA), sourceFile.id);
  }

  async function newJob(sourceFileIds: string[]): Promise<string> {
    const { data, error } = await adminDb()
      .from('job')
      .insert({
        tenant_id: tA,
        project_id: pA,
        kind: 'import',
        payload: { sourceFileIds },
        max_attempts: 3,
        created_by: a.appUserId,
      })
      .select('id')
      .single();
    if (error) throw error;
    return (data as { id: string }).id;
  }

  const jobFields = (id: string) => ({
    id,
    tenant_id: tA,
    project_id: pA,
    kind: 'import' as const,
    created_by: a.appUserId,
  });

  beforeAll(async () => {
    tA = await createTenant();
    [pA] = await createProjects(tA, 1);
    a = await createMember({ tenantId: tA, scope: 'all' });
    sA = await signIn(a.email);
    dxf = await send(
      'polycam_dxf',
      'image/vnd.dxf',
      'scan.dxf',
      new Uint8Array(readFileSync(CLEAN)),
    );
    glb = await send('polycam_glb', 'model/gltf-binary', 'scan.glb', new Uint8Array([1, 2, 3, 4]));
    broken = await send(
      'polycam_dxf',
      'image/vnd.dxf',
      'broken.dxf',
      new TextEncoder().encode('AutoCAD Binary DXF\r\n'),
    );
  }, 60000);

  afterAll(async () => {
    try {
      if (paths.length > 0) await adminDb().storage.from('sources').remove(paths);
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  it('detects the scan into one import_session, safe to run twice, and emits import.ready once', async () => {
    const jobId = await newJob([dxf.id, glb.id]);
    emitted.length = 0;
    await expectSafeToRunTwice('import', {
      payload: { sourceFileIds: [dxf.id, glb.id] },
      job: jobFields(jobId),
    });

    const { data: rows, error } = await adminDb()
      .from('import_session')
      .select(
        'id, tenant_id, project_id, source_file_id, job_id, source_kind, mode, status, items, summary, error',
      )
      .eq('job_id', jobId);
    expect(error).toBeNull();
    expect(rows).toHaveLength(1);
    const row = rows![0] as Record<string, unknown> & {
      items: Array<{ type: string; confidence: number }>;
    };
    expect(row).toMatchObject({
      tenant_id: tA,
      project_id: pA,
      source_file_id: dxf.id,
      source_kind: 'scan',
      mode: 'accept_fix',
      status: 'ready',
      error: null,
      summary: { walls: expected.semantic.walls.length, openings: 2, rooms: 1 },
    });
    const types = row.items.map((i) => i.type);
    expect(types.filter((t) => t === 'wall')).toHaveLength(expected.semantic.walls.length);
    expect(types.filter((t) => t === 'opening')).toHaveLength(2);
    expect(types.filter((t) => t === 'room')).toHaveLength(1);
    for (const item of row.items) expect(typeof item.confidence).toBe('number');

    const ready = emitted.filter((e) => e.name === 'import.ready');
    expect(ready).toEqual([
      {
        name: 'import.ready',
        payload: {
          projectId: pA,
          importSessionIds: [row.id],
          counts: { walls: 4, openings: 2, rooms: 1 },
        },
      },
    ]);
  });

  it('a file the parser cannot read gives a failed session with its code', async () => {
    const jobId = await newJob([broken.id]);
    await expectSafeToRunTwice('import', {
      payload: { sourceFileIds: [broken.id] },
      job: jobFields(jobId),
    });
    const { data } = await adminDb()
      .from('import_session')
      .select('status, error, items')
      .eq('job_id', jobId)
      .single();
    expect(data).toEqual({ status: 'failed', error: 'binary_dxf', items: [] });
  });

  // AC-EZD-2182-3: the five EZD-2182 tests below cover the notification (sent once to the uploader with its Import
  // review link, no email, a Retry, no starter, and the function closed to members and other companies).
  // AC-EZD-2182-4: they run in the gate's database tests (scripts/check.mjs), so the gate passes only when they do.
  // EZD-2182 AC-EZD-2182-1 (07 import.ready "Import review can open and the uploader is notified"; audit 2026-12-17
  // N11): the member who started the import gets one in-app "Import ready to review" whose link opens Import review
  // (/projects/[id]/import/[jobId], EZD-307); no email job.
  async function importNotices(userId: string) {
    return harnessSql()<
      {
        id: string;
        kind: string;
        project_id: string | null;
        payload: unknown;
        link: string;
        in_app: boolean;
      }[]
    >`
      select id, kind, project_id, payload, link, in_app from public.notification
      where tenant_id = ${tA}::uuid and user_id = ${userId}::uuid and kind = 'import_ready'
      order by created_at`;
  }

  it('EZD-2182 the uploader gets one in-app Import ready to review linking to Import review, and no email', async () => {
    const before = (await importNotices(a.appUserId)).length;
    const jobId = await newJob([dxf.id]);
    await expectSafeToRunTwice('import', {
      payload: { sourceFileIds: [dxf.id] },
      job: jobFields(jobId),
    });
    const notices = (await importNotices(a.appUserId)).slice(before);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({
      kind: 'import_ready',
      project_id: pA,
      payload: {},
      link: `/projects/${pA}/import/${jobId}`,
      in_app: true,
    });
    const emails = await harnessSql()`
      select id from public.job
      where kind = 'notification_email' and payload ->> 'notificationId' = ${notices[0].id}`;
    expect(emails).toHaveLength(0);

    // The bell lists it under the uploader's own session.
    const { data, error } = await sA.serverDb
      .from('notification')
      .select('id, kind, link')
      .eq('id', notices[0].id);
    expect(error).toBeNull();
    expect(data).toEqual([
      { id: notices[0].id, kind: 'import_ready', link: `/projects/${pA}/import/${jobId}` },
    ]);
  });

  it('EZD-2182 a Retry of the same job (sessions re-detected) tells the uploader again', async () => {
    const before = (await importNotices(a.appUserId)).length;
    const jobId = await newJob([dxf.id]);
    await expectSafeToRunTwice('import', {
      payload: { sourceFileIds: [dxf.id] },
      job: jobFields(jobId),
    });
    // retry_import removes the job's failed sessions and re-queues the same job; the rerun detects again.
    await adminDb().from('import_session').delete().eq('job_id', jobId);
    await expectSafeToRunTwice('import', {
      payload: { sourceFileIds: [dxf.id] },
      job: jobFields(jobId),
    });
    const notices = (await importNotices(a.appUserId)).slice(before);
    expect(notices.map((n) => n.link)).toEqual([
      `/projects/${pA}/import/${jobId}`,
      `/projects/${pA}/import/${jobId}`,
    ]);
  });

  it('EZD-2182 Email on for the kind still sends no email; a job with no starter notifies no one', async () => {
    await harnessSql()`
      insert into public.notification_setting (tenant_id, user_id, kind, in_app, email)
      values (${tA}::uuid, ${a.appUserId}::uuid, 'import_ready', true, true)
      on conflict (tenant_id, user_id, kind) do update set in_app = true, email = true`;
    const before = (await importNotices(a.appUserId)).length;
    const jobId = await newJob([dxf.id]);
    await expectSafeToRunTwice('import', {
      payload: { sourceFileIds: [dxf.id] },
      job: jobFields(jobId),
    });
    const notices = (await importNotices(a.appUserId)).slice(before);
    expect(notices).toHaveLength(1);
    const emails = await harnessSql()`
      select id from public.job
      where kind = 'notification_email' and payload ->> 'notificationId' = ${notices[0].id}`;
    expect(emails).toHaveLength(0);

    const { data: job } = await adminDb()
      .from('job')
      .insert({
        tenant_id: tA,
        project_id: pA,
        kind: 'import',
        payload: { sourceFileIds: [dxf.id] },
        max_attempts: 1,
      })
      .select('id')
      .single();
    const orphanId = (job as { id: string }).id;
    await expectSafeToRunTwice('import', {
      payload: { sourceFileIds: [dxf.id] },
      job: { id: orphanId, tenant_id: tA, project_id: pA, kind: 'import' },
    });
    const { data: sessions } = await adminDb()
      .from('import_session')
      .select('id')
      .eq('job_id', orphanId);
    expect(sessions).toHaveLength(1);
    const any = await harnessSql()`
      select id from public.notification where kind = 'import_ready' and link like ${'%/import/' + orphanId}`;
    expect(any).toHaveLength(0);
  });

  it("EZD-2182 notify_import_ready is the job runner's only: a member is refused and another company's id sends nothing", async () => {
    const jobId = await newJob([dxf.id]);
    const refused = await sA.serverDb.rpc('notify_import_ready', { p_tenant: tA, p_job: jobId });
    expect(refused.error?.code).toBe('42501');
    const tB = await createTenant();
    const wrong = await adminDb().rpc('notify_import_ready', { p_tenant: tB, p_job: jobId });
    expect(wrong.error).toBeNull();
    expect(wrong.data).toBeNull();
    const any = await harnessSql()`
      select id from public.notification where kind = 'import_ready' and link like ${'%/import/' + jobId}`;
    expect(any).toHaveLength(0);
  });

  it("a member reads their company's sessions and cannot write them", async () => {
    const { data, error } = await sA.serverDb.from('import_session').select('id, tenant_id');
    expect(error).toBeNull();
    expect(data!.length).toBeGreaterThan(0);
    expect(new Set(data!.map((r) => r.tenant_id))).toEqual(new Set([tA]));
    // No write policy: an update changes no row and an insert is refused by RLS.
    const write = await sA.serverDb
      .from('import_session')
      .update({ status: 'finished' })
      .eq('tenant_id', tA)
      .select('id');
    expect(write.error).toBeNull();
    expect(write.data).toEqual([]);
    const insert = await sA.serverDb.from('import_session').insert({
      tenant_id: tA,
      project_id: pA,
      source_file_id: dxf.id,
      source_kind: 'scan',
    });
    expect(insert.error?.code).toBe('42501');
  });

  it('another company cannot see the job’s files: a job of company B names A’s file and writes nothing', async () => {
    const tB = await createTenant();
    const [pB] = await createProjects(tB, 1);
    const { data: job } = await adminDb()
      .from('job')
      .insert({
        tenant_id: tB,
        project_id: pB,
        kind: 'import',
        payload: { sourceFileIds: [dxf.id] },
        max_attempts: 1,
      })
      .select('id')
      .single();
    const jobId = (job as { id: string }).id;
    await expectSafeToRunTwice('import', {
      payload: { sourceFileIds: [dxf.id] },
      job: { id: jobId, tenant_id: tB, project_id: pB, kind: 'import' },
    });
    const { data } = await adminDb().from('import_session').select('id').eq('job_id', jobId);
    expect(data).toEqual([]);
  });

  // EZD-306 AC-EZD-306-1 (S01 DXF: conversion choice; S02 Decisions "lists only items from the layers chosen for
  // conversion"): the same synthetic room uploaded as an architect DXF (kind dxf). Choosing its WALLS and DOORS
  // layers writes walls and the 1 door of the fixture (`semantic.door`; `entitiesByLayer`) and nothing from WINDOWS
  // or ROOMS. Walls: the fixture's 4 (`semantic.walls`) plus 1, because without WINDOWS nothing spans the south
  // wall's 36" window gap (`semantic.window` widthIn 36, more than the 0.5" tolerance), so that wall reads as two
  // runs (detect.ts: a gap is bridged only when no wider than the tolerance or spanned by a door or window).
  // A dxf drawing without a choice is reference only.
  describe('EZD-306 DXF conversion choice', () => {
    let drawing: SourceFileView;

    beforeAll(async () => {
      drawing = await send(
        'dxf',
        'image/vnd.dxf',
        'architect.dxf',
        new Uint8Array(readFileSync(CLEAN)),
      );
    }, 60000);

    it('AC-EZD-306-1: choosing two layers writes import review items only from those layers', async () => {
      const payload = {
        sourceFileIds: [drawing.id],
        dxfFiles: [
          {
            sourceFileId: drawing.id,
            layers: [
              { name: 'WALLS', role: 'walls' },
              { name: 'DOORS', role: 'doors' },
            ],
          },
        ],
      };
      const jobId = await newJob([drawing.id]);
      emitted.length = 0;
      await expectSafeToRunTwice('import', { payload, job: jobFields(jobId) });

      const { data: rows, error } = await adminDb()
        .from('import_session')
        .select('id, source_file_id, source_kind, status, items, summary')
        .eq('job_id', jobId);
      expect(error).toBeNull();
      expect(rows).toHaveLength(1);
      const row = rows![0] as Record<string, unknown> & {
        items: Array<{ type: string; kind?: string; layer: string }>;
      };
      expect(row).toMatchObject({
        source_file_id: drawing.id,
        source_kind: 'dxf',
        status: 'ready',
        summary: { walls: expected.semantic.walls.length + 1, openings: 1, rooms: 0 },
      });
      const walls = row.items.filter((i) => i.type === 'wall');
      const openings = row.items.filter((i) => i.type === 'opening');
      expect(walls).toHaveLength(expected.semantic.walls.length + 1);
      expect(openings.map((o) => o.kind)).toEqual(['door']);
      expect(row.items.filter((i) => i.type === 'room')).toEqual([]);
      expect(new Set(row.items.map((i) => i.layer))).toEqual(new Set(['WALLS', 'DOORS']));
      expect(emitted.filter((e) => e.name === 'import.ready')).toHaveLength(1);
    });

    it('a dxf drawing kept as reference only gets no session', async () => {
      const jobId = await newJob([drawing.id]);
      await expectSafeToRunTwice('import', {
        payload: { sourceFileIds: [drawing.id] },
        job: jobFields(jobId),
      });
      const { data } = await adminDb().from('import_session').select('id').eq('job_id', jobId);
      expect(data).toEqual([]);
    });
  });

  describeTenantIsolation('import_session', {
    makeRow: async (t, ctx) => {
      const id = randomUUID();
      const project = ctx.projectIds[0];
      const { error } = await adminDb()
        .from('source_file')
        .insert({
          id,
          tenant_id: t,
          project_id: project,
          kind: 'polycam_dxf',
          storage_path: `${t}/${project}/${id}`,
          original_name: 'iso.dxf',
          content_type: 'image/vnd.dxf',
          size_bytes: 1,
        });
      if (error) throw error;
      return {
        tenant_id: t,
        project_id: project,
        source_file_id: id,
        source_kind: 'scan',
        status: 'ready',
      };
    },
    update: { status: 'cancelled' },
  });
});
