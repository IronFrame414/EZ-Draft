// EZD-1411 on the local stack (S17 Save PDF; 08 Exports "Field pack | PDF + offline cache | Per-room pages, tasks, in
// user's language | View projects"; vault/build/assumptions/EZD-1411.md Settled "Pages and size": 11x17 landscape,
// 1224 x 792 pt, one page per room, one PDF per language, English always and Spanish when an assigned member uses
// Spanish, Spanish task text falling back to English; "Test numbers": page count = rooms in the seeded issue;
// CLAUDE.md rule 4).
//
// 1. Every field_pack_issue queues one export job { fieldPack: { issueId, languages } } and names it in pdf_job_id:
//    languages ["en"] with no Spanish member who can see the project, ["en", "es"] once one reads Spanish.
// 2. The job writes <tenant>/<project>/<job>/field-pack-en.pdf (and -es) in the exports bucket: two rooms, two
//    1224 x 792 pages, each with its room's tasks in the file's language.
// 3. The new storage policy: the assigned crew member (View projects, Listed on the project) reads the file; a member of
//    the same company Listed on another project, a member Listed on it without View projects, and a member of
//    another company do not.
import { randomUUID } from 'node:crypto';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedFieldPack } from '../../../../e2e/fixtures/field-pack';
import { holdJobQueueShared } from '../../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
} from '../../../../test-harness/rls/fixtures';
import { getHandlers } from '../handlers';
import type { PdfExportResult } from './pdf-export';

type Job = { id: string; tenant_id: string; project_id: string; payload: unknown; kind: string };

async function jobOf(issueId: string): Promise<Job> {
  const sql = harnessSql();
  const [row] = await sql<Job[]>`
    select j.id, j.tenant_id, j.project_id, j.payload, j.kind
    from public.field_pack_issue i join public.job j on j.id = i.pdf_job_id
    where i.id = ${issueId}::uuid`;
  if (!row) throw new Error('no job for the issue');
  return row;
}

async function run(job: Job): Promise<PdfExportResult> {
  const handler = getHandlers().export!;
  const outcome = await handler.run({
    job: { ...job, kind: 'export', attempts: 1, created_at: '2026-12-08T10:00:00.000Z' },
    payload: handler.payload.parse(job.payload),
    state: null,
    progress: async () => {},
    timeLeft: () => Number.MAX_SAFE_INTEGER,
    sleep: async () => {},
    signal: new AbortController().signal,
  } as never);
  return (outcome as { done: PdfExportResult }).done;
}

const open = async (bytes: Uint8Array) =>
  getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false }).promise;

const pageText = async (pdf: Awaited<ReturnType<typeof open>>, n: number) =>
  ((await (await pdf.getPage(n)).getTextContent()).items as { str?: string }[])
    .map((i) => i.str ?? '')
    .join(' ')
    .replace(/\s+/g, ' ');

describe('EZD-1411 field pack PDF job and storage policy', () => {
  let release: () => Promise<void>;
  let tA = '';
  let tB = '';
  let pA = '';
  let pOther = '';
  let crew = { email: '', appUserId: '', membershipId: '' };
  let otherCrew = { email: '' };
  let noView = { email: '' };
  let outsider = { email: '' };
  const paths: string[] = [];

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    tB = await createTenant();
    [pA, pOther] = (await createProjects(tA, 2)) as [string, string];
    const pB = (await createProjects(tB, 1))[0]!;
    crew = await createMember({ tenantId: tA, scope: 'listed', listed: [pA] });
    await setPermissions(tA, crew.membershipId, ['view_projects']);
    const other = await createMember({ tenantId: tA, scope: 'listed', listed: [pOther] });
    await setPermissions(tA, other.membershipId, ['view_projects']);
    otherCrew = other;
    const nv = await createMember({ tenantId: tA, scope: 'listed', listed: [pA] });
    await setPermissions(tA, nv.membershipId, ['check_off_tasks']);
    noView = nv;
    const out = await createMember({ tenantId: tB, scope: 'listed', listed: [pB] });
    await setPermissions(tB, out.membershipId, ['view_projects']);
    outsider = out;
  });

  afterAll(async () => {
    try {
      if (paths.length > 0) await adminDb().storage.from('exports').remove(paths);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('queues one export job per issue: English only with no Spanish member, then English and Spanish', async () => {
    const sql = harnessSql();
    const first = await seedFieldPack(sql, { tenantId: tA, projectId: pA, rooms: ['Kitchen'], versionNo: 1 });
    const j1 = await jobOf(first.issueId);
    expect(j1.kind).toBe('export');
    expect(j1.tenant_id).toBe(tA);
    expect(j1.project_id).toBe(pA);
    expect(j1.payload).toEqual({ fieldPack: { issueId: first.issueId, languages: ['en'] } });

    await sql`update public.app_user set language = 'es' where id = ${crew.appUserId}::uuid`;
    try {
      const second = await seedFieldPack(sql, { tenantId: tA, projectId: pA, rooms: ['Kitchen'], versionNo: 2 });
      expect((await jobOf(second.issueId)).payload).toEqual({
        fieldPack: { issueId: second.issueId, languages: ['en', 'es'] },
      });
      // A Spanish member who cannot see the project does not add Spanish.
      const third = await seedFieldPack(sql, { tenantId: tA, projectId: pOther, rooms: ['Kitchen'] });
      expect((await jobOf(third.issueId)).payload).toEqual({
        fieldPack: { issueId: third.issueId, languages: ['en'] },
      });
    } finally {
      await sql`update public.app_user set language = 'en' where id = ${crew.appUserId}::uuid`;
    }
  });

  it('writes one PDF per language, a 1224 x 792 page per room with its tasks, Spanish falling back to English', async () => {
    const sql = harnessSql();
    await sql`update public.app_user set language = 'es' where id = ${crew.appUserId}::uuid`;
    let seeded;
    try {
      seeded = await seedFieldPack(sql, {
        tenantId: tA,
        projectId: pA,
        rooms: ['Kitchen', 'Pantry'],
        versionNo: 3,
        tasks: [
          { text: 'Remove the upper cabinets', textEs: 'Quitar los gabinetes altos', phase: 'Demo', phasePosition: 0, position: 0, room: 'Kitchen' },
          { text: 'Paint the pantry shelves', phase: 'Finish', phasePosition: 4, position: 0, room: 'Pantry' },
          { text: 'Draft not issued', phase: 'Demo', phasePosition: 0, position: 1, room: 'Kitchen', status: 'draft' },
        ],
      });
    } finally {
      await sql`update public.app_user set language = 'en' where id = ${crew.appUserId}::uuid`;
    }
    const job = await jobOf(seeded.issueId);
    const result = await run(job);
    const [project] = await sql<{ name: string }[]>`select name from public.project where id = ${pA}::uuid`;
    expect(result.files.map((f) => [f.key, f.name, f.path])).toEqual([
      ['field-pack-en', `${project!.name} field pack Version 3.pdf`, `${tA}/${pA}/${job.id}/field-pack-en.pdf`],
      ['field-pack-es', `${project!.name} paquete de campo Versión 3.pdf`, `${tA}/${pA}/${job.id}/field-pack-es.pdf`],
    ]);
    paths.push(...result.files.map((f) => f.path));

    const read = async (path: string) => {
      const { data, error } = await adminDb().storage.from('exports').download(path);
      if (error) throw error;
      return open(new Uint8Array(await data.arrayBuffer()));
    };
    const en = await read(result.files[0]!.path);
    expect(en.numPages).toBe(2);
    for (const n of [1, 2]) {
      const [, , w, h] = (await en.getPage(n)).view;
      expect([w, h]).toEqual([1224, 792]);
    }
    const enKitchen = await pageText(en, 1);
    expect(enKitchen).toContain('Kitchen');
    expect(enKitchen).toContain('Remove the upper cabinets');
    expect(enKitchen).not.toContain('Draft not issued');
    expect(enKitchen).not.toContain('Paint the pantry shelves');
    expect(await pageText(en, 2)).toContain('Paint the pantry shelves');

    const es = await read(result.files[1]!.path);
    expect(es.numPages).toBe(2);
    expect(await pageText(es, 1)).toContain('Quitar los gabinetes altos');
    expect(await pageText(es, 1)).toContain('Tareas');
    // No Spanish text yet: the English one (EZD-1502 pointer).
    expect(await pageText(es, 2)).toContain('Paint the pantry shelves');
  });

  it('lets the assigned crew member with View projects read the file, and no one else', async () => {
    const sql = harnessSql();
    const seeded = await seedFieldPack(sql, { tenantId: tA, projectId: pA, rooms: ['Kitchen'], versionNo: 4 });
    const job = await jobOf(seeded.issueId);
    const result = await run(job);
    const path = result.files[0]!.path;
    paths.push(path);

    const can = async (email: string) => {
      const s = await signIn(email);
      const { data, error } = await s.serverDb.storage.from('exports').download(path);
      return error === null && data !== null && data.size > 0;
    };
    expect(await can(crew.email)).toBe(true);
    expect(await can(otherCrew.email)).toBe(false);
    expect(await can(noView.email)).toBe(false);
    expect(await can(outsider.email)).toBe(false);
  });

  it('refuses a member write to field_pack_issue, so no member can point an issue at another job', async () => {
    const s = await signIn(crew.email);
    const { data } = await s.serverDb
      .from('field_pack_issue')
      .update({ pdf_job_id: randomUUID() })
      .eq('project_id', pA)
      .select('id');
    expect(data ?? []).toEqual([]);
  });
});
