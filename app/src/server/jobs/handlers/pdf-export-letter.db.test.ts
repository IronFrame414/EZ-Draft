// EZD-3088b on the local stack (spec additions 2026-12-19-model-2-5d-build-spec.md "Scale and paper"; audit spec Q1;
// AC-EZD-3088b-1, -2): a project whose permit and client sets are saved at letter exports PDFs whose every page is
// 11 x 8 1/2 in landscape = 792 x 612 pt (72 points per inch), and on them every title block text prints inside the
// title block column (border 8.5/48 in, column 11/8 in wide on the right; board S13Sheets), so inside the page and
// right of the drawing area. No new table or policy (the job and model_object tables keep their own RLS tests).
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { randomUUID } from 'node:crypto';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
import { defaultSheetSetData, sheetDrawingArea } from '../../../lib/sheets/sheet-set';
import { getHandlers } from '../handlers';
import type { PdfExportPayload, PdfExportResult } from './pdf-export';

const CREATED_AT = '2026-12-30T10:00:00.000Z';
const LETTER = [0, 0, 792, 612];
type TextItem = { type?: string; tag?: string; str?: string; transform?: number[]; width?: number };
const TITLE_BLOCK_TAG = /^EZ_(tb_|sheet_title$|sheet_number$|sheet_scale$)/;

describe('EZD-3088b PDF export of letter sets', () => {
  let release: () => Promise<void>;
  let tA = '';
  let tB = '';
  let pA = '';
  let editor: Session;
  const jobIds: string[] = [];

  async function newJob(payload: PdfExportPayload): Promise<string> {
    const { data, error } = await adminDb()
      .from('job')
      .insert({ tenant_id: tA, project_id: pA, kind: 'export', payload, status: 'done', max_attempts: 3 })
      .select('id')
      .single();
    if (error) throw error;
    const id = (data as { id: string }).id;
    jobIds.push(id);
    return id;
  }

  async function run(payload: PdfExportPayload, job: { id: string; tenant_id: string; project_id: string }) {
    const handler = getHandlers().export!;
    const outcome = await handler.run({
      job: { ...job, kind: 'export', attempts: 1, created_at: CREATED_AT },
      payload: handler.payload.parse(payload),
      state: null,
      progress: async () => {},
      timeLeft: () => Number.MAX_SAFE_INTEGER,
      sleep: async () => {},
      signal: new AbortController().signal,
    } as never);
    return (outcome as { done: PdfExportResult }).done;
  }

  async function pdfAt(path: string) {
    const { data, error } = await adminDb().storage.from('exports').download(path);
    if (error) throw error;
    return getDocument({ data: new Uint8Array(await data.arrayBuffer()), disableFontFace: true, useSystemFonts: false })
      .promise;
  }

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    tB = await createTenant();
    const m = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, m.membershipId, ['view_projects', 'edit_model', 'create_projects']);
    editor = await signIn(m.email);
    const made = await editor.serverDb.rpc('create_project', {
      p_name: 'Golfview',
      p_address: '336 Golfview Rd',
      p_type: 'kitchen',
      p_customer_id: null as never,
      p_scope_of_work: null as never,
    });
    if (made.error) throw made.error;
    pA = (made.data as { project_id: string }[])[0]!.project_id;
    const [floor] = await harnessSql()<{ object_id: string }[]>`
      select object_id from public.model_object where project_id = ${pA}::uuid and type = 'floor'`;
    const lock = await editor.serverDb.rpc('acquire_edit_lock', { p_project: pA, p_device_id: 'dev-a' });
    if (lock.error) throw lock.error;
    const saved = await editor.serverDb.rpc('save_objects', {
      p_project: pA,
      p_lock_epoch: Number((lock.data as { lock_epoch: number }).lock_epoch),
      p_changes: [
        {
          id: randomUUID(),
          base_seq: 0,
          deleted: false,
          type: 'wall',
          schema_version: 1,
          data: {
            geometry: { start: { x: 0, y: 0 }, end: { x: 144, y: 0 } },
            status: 'existing',
            level: floor!.object_id,
            attributes: { thickness: 4.5, thicknessSide: 'right', height: 96, topCutToCeiling: false, bearing: false },
          },
        },
        // Both sets saved at letter.
        ...(['permit', 'client'] as const).map((kind) => ({
          id: randomUUID(),
          base_seq: 0,
          deleted: false,
          type: 'sheet_set',
          schema_version: CURRENT_SCHEMA_VERSION,
          data: { ...defaultSheetSetData(kind), size: '8.5x11' },
        })),
      ],
    });
    if (saved.error) throw saved.error;
  }, 120000);

  afterAll(async () => {
    try {
      for (const id of jobIds) {
        const prefix = `${tA}/${pA}/${id}`;
        const { data } = await adminDb().storage.from('exports').list(prefix, { limit: 1000 });
        const names = (data ?? []).map((o) => `${prefix}/${o.name}`);
        if (names.length > 0) await adminDb().storage.from('exports').remove(names);
      }
      if (jobIds.length > 0) await adminDb().from('job').delete().in('id', jobIds);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('AC-EZD-3088b-1 the permit set saved at letter exports every page at 792 x 612 pt', async () => {
    const id = await newJob({ set: 'permit' });
    const result = await run({ set: 'permit' }, { id, tenant_id: tA, project_id: pA });
    expect(result.files).toHaveLength(1);
    const pdf = await pdfAt(result.files[0]!.path);
    expect(pdf.numPages).toBe(result.files[0]!.sheets.length);
    expect(pdf.numPages).toBeGreaterThan(1);
    for (let n = 1; n <= pdf.numPages; n++) expect((await pdf.getPage(n)).view).toEqual(LETTER);
  });

  it('AC-EZD-3088b-1 the client set saved at letter exports at 792 x 612 pt', async () => {
    const id = await newJob({ set: 'client' });
    const result = await run({ set: 'client' }, { id, tenant_id: tA, project_id: pA });
    const pdf = await pdfAt(result.files[0]!.path);
    for (let n = 1; n <= pdf.numPages; n++) expect((await pdf.getPage(n)).view).toEqual(LETTER);
  });

  it('AC-EZD-3088b-2 on every letter page the title block texts print inside the column, right of the drawing area', async () => {
    const id = await newJob({ set: 'permit' });
    const result = await run({ set: 'permit' }, { id, tenant_id: tA, project_id: pA });
    const pdf = await pdfAt(result.files[0]!.path);
    const margin = 8.5 / 48;
    const left = (11 - margin - 11 / 8) * 72;
    const right = (11 - margin) * 72;
    const area = sheetDrawingArea('8.5x11');
    for (let n = 1; n <= pdf.numPages; n++) {
      const content = await (await pdf.getPage(n)).getTextContent({ includeMarkedContent: true });
      const stack: string[] = [];
      const tags = new Set<string>();
      for (const item of content.items as TextItem[]) {
        if (item.type === 'beginMarkedContent' || item.type === 'beginMarkedContentProps') stack.push(item.tag ?? '');
        else if (item.type === 'endMarkedContent') stack.pop();
        else if (typeof item.str === 'string' && item.str.trim() !== '') {
          const tag = stack[stack.length - 1] ?? '';
          if (!TITLE_BLOCK_TAG.test(tag)) continue;
          tags.add(tag);
          const x = item.transform![4]!;
          const y = item.transform![5]!;
          const where = `page ${n} ${tag} "${item.str}"`;
          expect(x, where).toBeGreaterThanOrEqual(left - 0.5);
          expect(x, where).toBeGreaterThan((area.x + area.width) * 72);
          expect(x + item.width!, where).toBeLessThanOrEqual(right + 0.5);
          expect(y, where).toBeGreaterThanOrEqual(margin * 72 - 0.5);
          expect(y, where).toBeLessThanOrEqual((8.5 - margin) * 72 + 0.5);
        }
      }
      for (const t of ['EZ_tb_project', 'EZ_tb_address', 'EZ_sheet_number', 'EZ_sheet_title', 'EZ_tb_sheet_of'])
        expect(tags.has(t), `page ${n} ${t}`).toBe(true);
    }
  });
});
