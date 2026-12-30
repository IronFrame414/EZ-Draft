// EZD-2174 (AC-EZD-2174-1, -2; spec readiness audit 2026-12-17 N1): a manual revision cloud drawn on a sheet and the
// cloud on a changed sheet note print in the permit set PDF, the client sheet images and the DXF, with the delta the
// Sheets preview shows. Local database, real sign-in, the real triggers:
// 1. A wall and the permit set (a keynote, a text note, a note later changed back, and a manual cloud drawn before
//    Rev 0) are saved; Rev 0 is issued.
// 2. The keynote and the text note are changed, the text note's cloud is hidden for Rev 1, the third note is changed
//    and changed back, and a manual cloud is drawn in Rev 1.
// 3. The DXF (a live-model export) clouds the draft: its changed notes are the database's own draft
//    (revision_draft_objects) less the objects, and each sheet block carries the clouds on EZ-REV.
// 4. The permit set is sent to the client (Rev 1): the client sheet images job and the Rev 1 PDF export print the same
//    clouds; the Rev 0 PDF prints only the manual cloud drawn before Rev 0, with no delta.
// The raster step is stubbed (it records the pages it is given); the PDF writer is wrapped to record its pages.
import { CURRENT_SCHEMA_VERSION, createWallData, type SheetAnnotation } from '@ezdraft/geometry';
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { holdJobQueueShared } from '../../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../../test-harness/rls/fixtures';
import { defaultSheetSetData } from '../../../lib/sheets/sheet-set';
import type { Database } from '../../db/database.types';
import { sendToClient } from '../../sends/sends';
import { issuePermitSet, loadRevisionDraft } from '../../sheets/issue-revision';
import { writeCadFile } from '../dxf-export/run';
import { DXF_LAYERS, sheetBlockName } from '../dxf-export/write-dxf';
import { getHandlers } from '../handlers';
import { readObjects, readVersionObjects, type PdfExportPayload, type PdfExportResult } from '../handlers/pdf-export';
import { parseReferenceDxf } from '../reference-dxf/convert';
import { draftNoteChanges } from './revision-print';
import type { PdfSheet } from './write-pdf';

const seen = vi.hoisted(() => ({ pdf: [] as PdfSheet[][], images: [] as PdfSheet[] }));
vi.mock('./write-pdf', async (importOriginal) => {
  const real = await importOriginal<typeof import('./write-pdf')>();
  return {
    ...real,
    writePdf: (input: Parameters<typeof real.writePdf>[0]) => {
      seen.pdf.push([...input.sheets]);
      return real.writePdf(input);
    },
  };
});
vi.mock('../client-sheet-images/raster', () => ({
  SHEET_IMAGE_TYPE: 'image/webp',
  sheetImages: async (_size: unknown, page: PdfSheet) => {
    seen.images.push(page);
    const img = { bytes: Buffer.from('stub'), width: 1, height: 1 };
    return { full: img, thumb: img };
  },
}));

const ENV = { EMAIL_TRANSPORT: 'stub', EMAIL_FROM: 'EZ Draft Test <test@example.test>' };

const KEYNOTE = randomUUID();
const TEXT = randomUUID();
const UNDONE = randomUUID();
const OLD_CLOUD = randomUUID();
const NEW_CLOUD = randomUUID();
const SET = randomUUID();

const keynote = (text: string): SheetAnnotation => ({ id: KEYNOTE, sheet: 'A-1', kind: 'keynote', at: { x: 10, y: 5 }, number: 1, text });
const textNote = (text: string): SheetAnnotation => ({ id: TEXT, sheet: 'A-1', kind: 'text', at: { x: 14, y: 8 }, text });
const undone = (text: string): SheetAnnotation => ({ id: UNDONE, sheet: 'A-1', kind: 'text', at: { x: 16, y: 12 }, text });
// Drawn before Rev 0 (no number): 1" a side at (20, 10).
const oldCloud: SheetAnnotation = {
  id: OLD_CLOUD,
  sheet: 'A-1',
  kind: 'cloud',
  boundary: [
    { x: 20, y: 10 },
    { x: 21, y: 10 },
    { x: 21, y: 11 },
    { x: 20, y: 11 },
  ],
};
// Drawn in Rev 1: 3" x 2" at (2, 2).
const MANUAL_BOUNDARY = [
  { x: 2, y: 2 },
  { x: 5, y: 2 },
  { x: 5, y: 4 },
  { x: 2, y: 4 },
];
const newCloud: SheetAnnotation = { id: NEW_CLOUD, sheet: 'A-1', kind: 'cloud', boundary: MANUAL_BOUNDARY, rev: 1 };
// The keynote's cloud: its 0.3" square on (10, 5) stood off 0.25", 0.8" a side (CLOUD_OFFSET_IN, CLOUD_MIN_SIDE_IN).
const KEYNOTE_CLOUD = [
  { x: 9.6, y: 4.6 },
  { x: 10.4, y: 4.6 },
  { x: 10.4, y: 5.4 },
  { x: 9.6, y: 5.4 },
];

type Ent = { type: string; layer?: string; text?: string };

async function cloudTexts(path: string): Promise<string[]> {
  const { data, error } = await adminDb().storage.from('exports').download(path);
  if (error) throw error;
  const pdf = await getDocument({
    data: new Uint8Array(await data.arrayBuffer()),
    disableFontFace: true,
    useSystemFonts: false,
  }).promise;
  const out: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const content = await (await pdf.getPage(i)).getTextContent({ includeMarkedContent: true });
    const stack: string[] = [];
    let text = '';
    for (const item of content.items as { type?: string; tag?: string; str?: string }[]) {
      if (item.type === 'beginMarkedContent' || item.type === 'beginMarkedContentProps') stack.push(item.tag ?? '');
      else if (item.type === 'endMarkedContent') stack.pop();
      else if (typeof item.str === 'string' && stack.includes('EZ_revision_clouds')) text += item.str;
    }
    if (text !== '') out.push(text);
  }
  return out;
}

const close = (a: readonly { x: number; y: number }[], b: readonly { x: number; y: number }[]) => {
  expect(a).toHaveLength(b.length);
  a.forEach((p, i) => {
    expect(p.x).toBeCloseTo(b[i]!.x, 9);
    expect(p.y).toBeCloseTo(b[i]!.y, 9);
  });
};

describe('EZD-2174 manual clouds and changed-note clouds in the PDF, the client images and the DXF (database)', () => {
  let release: () => Promise<void>;
  let tenant = '';
  let project = '';
  let userId = '';
  let s: Session;
  const prefixes: string[] = [];
  const jobIds: string[] = [];
  const db = () => s.serverDb as unknown as SupabaseClient<Database>;

  let epoch = 0;
  let setSeq = 0;
  async function saveSet(annotations: SheetAnnotation[], hidden: { rev: number; id: string }[] = []): Promise<void> {
    const r = await s.serverDb.rpc('save_objects', {
      p_project: project,
      p_lock_epoch: epoch,
      p_changes: [
        {
          id: SET,
          base_seq: setSeq,
          deleted: false,
          type: 'sheet_set',
          schema_version: CURRENT_SCHEMA_VERSION,
          data: { ...defaultSheetSetData('permit'), size: '24x36', annotations, ...(hidden.length > 0 ? { hiddenClouds: hidden } : {}) },
        },
      ],
    });
    if (r.error) throw r.error;
    setSeq += 1;
  }

  // An issued revision's PDF (`revNo`), or the live model's (null, as the Exports menu queues it).
  async function exportPdf(revNo: number | null): Promise<PdfExportResult> {
    let payload: PdfExportPayload = { set: 'permit' };
    if (revNo !== null) {
      const [rev] = await harnessSql()<{ model_version_id: string }[]>`
        select model_version_id::text from public.permit_revision
        where project_id = ${project}::uuid and rev_no = ${revNo}`;
      payload = { set: 'permit', revision: revNo, modelVersionId: rev!.model_version_id };
    }
    const { data, error } = await adminDb()
      .from('job')
      .insert({ tenant_id: tenant, project_id: project, kind: 'export', payload, status: 'done', max_attempts: 3, created_by: userId })
      .select('id, created_at')
      .single();
    if (error) throw error;
    jobIds.push(data.id);
    prefixes.push(`${tenant}/${project}/${data.id}`);
    const handler = getHandlers().export!;
    const outcome = await handler.run({
      job: { id: data.id, tenant_id: tenant, project_id: project, kind: 'export', attempts: 1, created_at: data.created_at, created_by: userId },
      payload: handler.payload.parse(payload),
      state: null,
      progress: async () => {},
      timeLeft: () => Number.MAX_SAFE_INTEGER,
      sleep: async () => {},
      signal: new AbortController().signal,
    } as never);
    return (outcome as { done: PdfExportResult }).done;
  }

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tenant = await createTenant();
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    userId = m.appUserId;
    await setPermissions(tenant, m.membershipId, [
      'view_projects',
      'create_projects',
      'edit_model',
      'send_to_client',
      'issue_permit_sets',
      'issue_revisions',
    ]);
    s = await signIn(m.email);
    const made = await s.serverDb.rpc('create_project', {
      p_name: 'Sheet clouds 2174',
      p_address: '336 Golfview Rd',
      p_type: 'kitchen',
      p_customer_id: null as never,
      p_scope_of_work: null as never,
    });
    if (made.error) throw made.error;
    project = (made.data as { project_id: string }[])[0]!.project_id;
    const sql = harnessSql();
    const [c] = await sql<{ id: string }[]>`
      insert into public.customer (tenant_id, name, email)
      values (${tenant}::uuid, 'Zed Co', ${`zed-${randomUUID()}@example.test`}) returning id`;
    await sql`update public.project set customer_id = ${c!.id}::uuid where id = ${project}::uuid`;

    const [floor] = await sql<{ object_id: string }[]>`
      select object_id::text from public.model_object where project_id = ${project}::uuid and type = 'floor' limit 1`;
    const lock = await s.serverDb.rpc('acquire_edit_lock', { p_project: project, p_device_id: 'dev-2174' });
    if (lock.error) throw lock.error;
    epoch = Number((lock.data as { lock_epoch: number }).lock_epoch);
    const w = createWallData({ start: { x: 0, y: 0 }, end: { x: 144, y: 0 }, level: floor!.object_id });
    if (!w.ok) throw new Error(w.reason);
    const wall = await s.serverDb.rpc('save_objects', {
      p_project: project,
      p_lock_epoch: epoch,
      p_changes: [{ id: randomUUID(), base_seq: 0, deleted: false, type: 'wall', schema_version: CURRENT_SCHEMA_VERSION, data: w.data }],
    });
    if (wall.error) throw wall.error;
    await saveSet([keynote('New 2x10 header'), textNote('VERIFY IN FIELD'), undone('MATCH EXISTING'), oldCloud]);

    const r0 = await issuePermitSet(db(), { projectId: project, description: null, electrical: null, ip: null });
    if (!r0.ok) throw new Error('issue refused: ' + r0.code);

    // Rev 1 draft: two notes changed (the text note's cloud hidden by hand), one changed and changed back, one manual
    // cloud drawn.
    await saveSet([keynote('New 2x12 header'), textNote('VERIFY ALL IN FIELD'), undone('MATCH NEW'), oldCloud]);
    await saveSet(
      [keynote('New 2x12 header'), textNote('VERIFY ALL IN FIELD'), undone('MATCH EXISTING'), oldCloud, newCloud],
      [{ rev: 1, id: TEXT }],
    );
  }, 180000);

  afterAll(async () => {
    try {
      const rows = await harnessSql()<{ name: string }[]>`
        select name from storage.objects where bucket_id = 'exports' and name like ${tenant + '/%'}`;
      if (rows.length > 0) await adminDb().storage.from('exports').remove(rows.map((r) => r.name));
      if (jobIds.length > 0) await adminDb().from('job').delete().in('id', jobIds);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it("the DXF's draft notes are the database's draft: the changed notes, not the one changed back", async () => {
    const objects = await readObjects(adminDb(), tenant, project);
    const draft = await draftNoteChanges(adminDb(), { tenantId: tenant, projectId: project, objects }, readVersionObjects);
    expect(draft).toEqual({ rev: 1, changed: [KEYNOTE, TEXT].map((id) => id.toLowerCase()).sort() });
    // The Sheets screen's draft (public.revision_draft_objects) holds the same notes.
    const screen = await loadRevisionDraft(db(), project);
    expect(screen.filter((id) => [KEYNOTE, TEXT, UNDONE].map((n) => n.toLowerCase()).includes(id)).sort()).toEqual(
      draft.changed,
    );
  });

  it('AC-EZD-2174-1, -2 the DXF sheet block carries the keynote cloud and both manual clouds, each with delta 1', async () => {
    const dir = `${tenant}/${project}/${randomUUID()}`;
    prefixes.push(dir);
    const file = await writeCadFile(adminDb(), { tenantId: tenant, projectId: project, dir, level: null }, { readObjects, readVersionObjects });
    const { data, error } = await adminDb().storage.from('exports').download(file.path);
    if (error) throw error;
    const parsed = parseReferenceDxf(await data.text()) as unknown as { blocks?: Record<string, { entities?: Ent[] }> };
    const a1 = (parsed.blocks![sheetBlockName('A-1')]!.entities ?? []).filter((e) => e.layer === DXF_LAYERS.revision);
    // Scallops of 3/8" chord, round(side / chord) a side: the 0.8" keynote cloud 2 a side (8), the 3" x 2" cloud 8
    // and 5 (26), the 1" cloud 3 a side (12). The hidden text note cloud is not written.
    expect(a1.filter((e) => e.type === 'ARC')).toHaveLength(8 + 26 + 12);
    expect(a1.filter((e) => e.type === 'TEXT').map((e) => e.text)).toEqual(['1', '1', '1']);
  });

  it('AC-EZD-2174-1 a permit PDF of the live model clouds the draft as the preview: the changed keynote and both manual clouds, delta 1', async () => {
    seen.pdf.length = 0;
    const done = await exportPdf(null);
    const clouds = seen.pdf.flat().flatMap((p) => (p.clouds ?? []).map((c) => [p.number, c.id.toLowerCase(), c.source, c.rev]));
    expect(clouds).toEqual([
      ['A-1', KEYNOTE.toLowerCase(), 'auto', 1],
      ['A-1', OLD_CLOUD.toLowerCase(), 'manual', 1],
      ['A-1', NEW_CLOUD.toLowerCase(), 'manual', 1],
    ]);
    const texts = (await Promise.all(done.files.map((f) => cloudTexts(f.path)))).flat();
    expect(texts).toEqual(['111']);
  });

  it('AC-EZD-2174-1, -2 the Rev 1 client sheet images and PDF print the same clouds', async () => {
    const sent = await sendToClient(
      db(),
      { projectId: project, note: null, set: { kind: 'permit', id: null } },
      { env: ENV, requestIp: async () => null, kick: () => {} },
    );
    if (!sent.ok) throw new Error('send refused: ' + sent.code);
    prefixes.push(`${tenant}/${project}/client-sheets/${sent.send.id}`);
    const [job] = await harnessSql()<{ id: string; tenant_id: string; project_id: string }[]>`
      select id, tenant_id, project_id from public.job
      where kind = 'client_sheet_images' and payload ->> 'sentPackageId' = ${sent.send.id}`;
    const handler = getHandlers().client_sheet_images!;
    let state: unknown = null;
    for (;;) {
      const outcome = await handler.run({
        job: { ...job!, kind: 'client_sheet_images', attempts: 1 },
        payload: handler.payload.parse({ sentPackageId: sent.send.id }),
        state,
        progress: async () => {},
        timeLeft: () => Number.MAX_SAFE_INTEGER,
        sleep: async () => {},
        signal: new AbortController().signal,
      } as never);
      if ('done' in outcome) break;
      state = outcome.continue;
    }

    const check = (pages: readonly PdfSheet[]) => {
      const clouds = pages.flatMap((p) => (p.clouds ?? []).map((c) => ({ sheet: p.number, ...c })));
      expect(clouds.map((c) => [c.sheet, c.id.toLowerCase(), c.source, c.rev])).toEqual([
        ['A-1', KEYNOTE.toLowerCase(), 'auto', 1],
        ['A-1', OLD_CLOUD.toLowerCase(), 'manual', 1],
        ['A-1', NEW_CLOUD.toLowerCase(), 'manual', 1],
      ]);
      close(clouds[0]!.boundary, KEYNOTE_CLOUD);
      close(clouds[2]!.boundary, MANUAL_BOUNDARY);
      close([clouds[2]!.tag], [{ x: 5, y: 2 }]);
    };
    check(seen.images);

    seen.pdf.length = 0;
    const done = await exportPdf(1);
    check(seen.pdf.flat());
    // The issued file prints the three delta numbers, all on one page (A-1).
    const texts = (await Promise.all(done.files.map((f) => cloudTexts(f.path)))).flat();
    expect(texts).toEqual(['111']);
  });

  it('the Rev 0 PDF prints the manual cloud drawn before Rev 0, with no delta, and no note cloud', async () => {
    seen.pdf.length = 0;
    const done = await exportPdf(0);
    const clouds = seen.pdf.flat().flatMap((p) => (p.clouds ?? []).map((c) => [p.number, c.id.toLowerCase(), c.rev]));
    expect(clouds).toEqual([['A-1', OLD_CLOUD.toLowerCase(), null]]);
    const texts = (await Promise.all(done.files.map((f) => cloudTexts(f.path)))).flat();
    expect(texts).toEqual([]);
  });
});
