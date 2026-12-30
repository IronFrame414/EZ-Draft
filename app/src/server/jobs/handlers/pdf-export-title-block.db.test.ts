// EZD-2109 AC-EZD-2109-1 to -4 on the local stack: an issued permit set's PDF prints on every sheet the title block
// values the Sheets preview shows, from the same rows, read back per page with pdf.js from the field tags. Expected
// values come from the fixture typed below and the spec:
//   - S13 Data shown "Title block" and Decision 6 (code edition and scope of work under the address), S15b (company
//     logo, license and contact as switched on in Settings, Title block; "Drawn by uses the issuing user's initials":
//     Josh Bishop is JB), 09h Sheet set rules "Title block"; the block prints the company and project names in capitals;
//   - Q-0765: an automatic project with a permit application date before 12/31/2026 runs FBC 8th ed. with NEC 2020,
//     whose wording is the code edition label "FBC 8th ed. · NEC 2020" (board S15gCode); the middle dot is drawn as an
//     outline (scope-text.ts), so the text reads "FBC 8th ed. NEC 2020";
//   - the revisions table (S13 Data shown "revisions table (no, date, description)"): Rev 0 with no description reads
//     "Permit set" (board S13Sheets), dates MM/DD/YY of the issue's day (lib/sheets/revisions.ts revisionDate); a Rev 1
//     PDF lists Rev 0 and Rev 1, a Rev 0 PDF lists Rev 0 only, even when made again after Rev 1;
//   - the default permit set of a kitchen project is 9 sheets (EZD-715's list), so the pages read "1 OF 9" to "9 OF 9";
//   - AC-EZD-2109-4: the client sheet images of the Rev 0 set sent to the client carry the same title block values as
//     the Rev 0 PDF's pages.
//   - AC-EZD-2109-5 (the gate passes): the gate's test step runs the app Vitest project and the geometry package's
//     tests, which take this file, pdf-export/title-block-pdf.test.ts, pdf-export/title-block-image.test.ts and
//     packages/geometry/src/drawing/title-block-items.test.ts with the existing export, title block and client sheet
//     image tests (unchanged).
// No new table or policy (the tables read keep their own RLS tests); every read is filtered by the job's tenant.
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { CURRENT_SCHEMA_VERSION, type TitleBlockValues } from '@ezdraft/geometry';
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
import { logoPathFor } from '../../company/company';
import type { Database } from '../../db/database.types';
import { issuePermitSet } from '../../sheets/issue-revision';
import { newClientToken } from '../../sends/token';
import { revisionDate } from '../../../lib/sheets/revisions';
import { defaultSheetSetData } from '../../../lib/sheets/sheet-set';
import { getHandlers } from '../handlers';
import type { PdfExportPayload, PdfExportResult } from './pdf-export';

// What the PDF writer and the client sheet images were given, page by page.
const seen = vi.hoisted(() => ({
  pdf: [] as { number: string; titleBlock?: { values: unknown } }[][],
  images: [] as { number: string; titleBlock?: { values: unknown } }[],
}));
vi.mock('../pdf-export/write-pdf', async (importOriginal) => {
  const real = await importOriginal<typeof import('../pdf-export/write-pdf')>();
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
  sheetImages: async (_size: unknown, sheet: { number: string; titleBlock?: { values: unknown } }) => {
    seen.images.push(sheet);
    const img = { bytes: Buffer.from('img'), width: 2400, height: 1600 };
    return { full: img, thumb: { ...img, width: 400, height: 267 } };
  },
}));

const BASE = ['view_projects', 'create_projects', 'edit_model', 'issue_permit_sets', 'issue_revisions'] as const;
// EZD-3075a: the default permit set has ten sheets (D-1 and X-1).
const SHEETS = 10;

const load = (bytes: Uint8Array) =>
  getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false }).promise;

type TextItem = { type?: string; tag?: string; str?: string };

async function readPages(path: string) {
  const { data, error } = await adminDb().storage.from('exports').download(path);
  if (error) throw error;
  const pdf = await load(new Uint8Array(await data.arrayBuffer()));
  const out: { texts: Map<string, string[]>; images: string[] }[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent({ includeMarkedContent: true });
    const stack: string[] = [];
    const texts = new Map<string, string[]>();
    for (const item of content.items as TextItem[]) {
      if (item.type === 'beginMarkedContent' || item.type === 'beginMarkedContentProps') stack.push(item.tag ?? '');
      else if (item.type === 'endMarkedContent') stack.pop();
      else if (typeof item.str === 'string' && item.str.trim() !== '') {
        const tag = stack[stack.length - 1] ?? '';
        texts.set(tag, [...(texts.get(tag) ?? []), item.str.replace(/\s+/g, ' ').trim()]);
      }
    }
    const ops = await page.getOperatorList();
    const tags: string[] = [];
    const images: string[] = [];
    ops.fnArray.forEach((fn, k) => {
      const a = (ops.argsArray[k] as unknown[] | null)?.[0];
      if (fn === OPS.beginMarkedContent || fn === OPS.beginMarkedContentProps)
        tags.push(typeof a === 'string' ? a : ((a as { name?: string } | null)?.name ?? ''));
      else if (fn === OPS.endMarkedContent) tags.pop();
      else if (fn === OPS.paintImageXObject) images.push(tags[tags.length - 1] ?? '');
    });
    out.push({ texts, images });
  }
  return out;
}

describe('EZD-2109 permit set PDF title block (database)', () => {
  let release: () => Promise<void>;
  let tA = '';
  let pA = '';
  let userId = '';
  let editor: Session;
  let logoPath = '';
  const jobIds: string[] = [];
  const sentIds: string[] = [];
  const issued: { revNo: number; modelVersionId: string; issuedAt: string }[] = [];

  const db = () => editor.serverDb as unknown as SupabaseClient<Database>;

  async function exportRev(revNo: number): Promise<PdfExportResult> {
    const rev = issued.find((r) => r.revNo === revNo)!;
    const payload: PdfExportPayload = { set: 'permit', revision: revNo, modelVersionId: rev.modelVersionId };
    const { data, error } = await adminDb()
      .from('job')
      .insert({ tenant_id: tA, project_id: pA, kind: 'export', payload, status: 'done', max_attempts: 3, created_by: userId })
      .select('id, created_at')
      .single();
    if (error) throw error;
    jobIds.push(data.id);
    const handler = getHandlers().export!;
    const outcome = await handler.run({
      job: { id: data.id, tenant_id: tA, project_id: pA, kind: 'export', attempts: 1, created_at: data.created_at, created_by: userId },
      payload: handler.payload.parse(payload),
      state: null,
      progress: async () => {},
      timeLeft: () => Number.MAX_SAFE_INTEGER,
      sleep: async () => {},
      signal: new AbortController().signal,
    } as never);
    return (outcome as { done: PdfExportResult }).done;
  }

  async function issue(description: string | null): Promise<void> {
    const r = await issuePermitSet(db(), { projectId: pA, description, electrical: null, ip: null });
    if (!r.ok) throw new Error(r.code);
    issued.push({ revNo: r.revNo, modelVersionId: r.modelVersionId, issuedAt: r.issuedAt });
  }

  async function saveWall(length: number, epoch: number, floor: string): Promise<void> {
    const saved = await editor.serverDb.rpc('save_objects', {
      p_project: pA,
      p_lock_epoch: epoch,
      p_changes: [
        {
          id: randomUUID(),
          base_seq: 0,
          deleted: false,
          type: 'wall',
          schema_version: 1,
          data: {
            geometry: { start: { x: 0, y: length }, end: { x: 144, y: length } },
            status: 'existing',
            level: floor,
            attributes: { thickness: 4.5, thicknessSide: 'right', height: 96, topCutToCeiling: false, bearing: false },
          },
        },
      ],
    });
    if (saved.error) throw saved.error;
  }

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    const m = await createMember({ tenantId: tA, scope: 'all' });
    userId = m.appUserId;
    await setPermissions(tA, m.membershipId, [...BASE]);
    editor = await signIn(m.email);
    const made = await editor.serverDb.rpc('create_project', {
      p_name: 'Golfview kitchen',
      p_address: '336 Golfview Rd, North Palm Beach, FL 33408',
      p_type: 'kitchen',
      p_customer_id: null as never,
      p_scope_of_work: 'Kitchen remodel' as never,
    });
    if (made.error) throw made.error;
    pA = (made.data as { project_id: string }[])[0]!.project_id;

    const sql = harnessSql();
    logoPath = logoPathFor(tA, 'png');
    const logo = await sharp({ create: { width: 80, height: 20, channels: 3, background: '#336699' } }).png().toBuffer();
    const up = await adminDb().storage.from('media').upload(logoPath, logo, { contentType: 'image/png', upsert: true });
    if (up.error) throw up.error;
    await sql`update public.tenant set name = 'Worth Properties LLC', license_no = 'CGC1530000',
      contact = ${sql.json({ phone: '(561) 555-0100', email: 'office@worth.test' } as never)},
      title_block = ${sql.json({ show_company: true } as never)}, code_edition = 'by_permit_date',
      logo_path = ${logoPath} where id = ${tA}::uuid`;
    await sql`update public.app_user set name = 'Josh Bishop' where id = ${userId}::uuid`;
    const [record] = await sql<{ id: string }[]>`
      insert into public.property_record (tenant_id, owner, parcel_no)
      values (${tA}::uuid, 'Jane Smith', '68-43-42-04-00-000-0010') returning id`;
    await sql`update public.project set property_record_id = ${record!.id}::uuid, code_edition_auto = true,
      permit_application_date = '2026-06-01' where id = ${pA}::uuid`;

    const [floor] = await sql<{ object_id: string }[]>`
      select object_id from public.model_object where project_id = ${pA}::uuid and type = 'floor'`;
    const lock = await editor.serverDb.rpc('acquire_edit_lock', { p_project: pA, p_device_id: 'dev-2109' });
    if (lock.error) throw lock.error;
    const epoch = Number((lock.data as { lock_epoch: number }).lock_epoch);
    // EZD-3088a: a new permit set is 11x17 now; this project's set is saved at 24x36, the paper this test reads.
    const set = await editor.serverDb.rpc('save_objects', {
      p_project: pA,
      p_lock_epoch: epoch,
      p_changes: [
        {
          id: randomUUID(),
          base_seq: 0,
          deleted: false,
          type: 'sheet_set',
          schema_version: CURRENT_SCHEMA_VERSION,
          data: { ...defaultSheetSetData('permit'), size: '24x36' },
        },
      ],
    });
    if (set.error) throw set.error;
    await saveWall(0, epoch, floor!.object_id);
    await issue(null);
    await saveWall(60, epoch, floor!.object_id);
    await issue('Window added');
  }, 180000);

  afterAll(async () => {
    try {
      for (const prefix of [
        ...jobIds.map((id) => `${tA}/${pA}/${id}`),
        ...sentIds.map((id) => `${tA}/${pA}/client-sheets/${id}`),
      ]) {
        const { data } = await adminDb().storage.from('exports').list(prefix, { limit: 1000 });
        const names = (data ?? []).map((o) => `${prefix}/${o.name}`);
        if (names.length > 0) await adminDb().storage.from('exports').remove(names);
      }
      if (logoPath !== '') await adminDb().storage.from('media').remove([logoPath]);
      if (jobIds.length > 0) await adminDb().from('job').delete().in('id', jobIds);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('AC-EZD-2109-1, -2 every sheet of the Rev 0 PDF prints the title block values', async () => {
    const result = await exportRev(0);
    expect(result.files).toHaveLength(1);
    const pages = await readPages(result.files[0]!.path);
    expect(pages).toHaveLength(SHEETS);
    const rev0Date = revisionDate(issued[0]!.issuedAt);
    for (const [i, p] of pages.entries()) {
      const t = (field: string) => (p.texts.get(`EZ_tb_${field}`) ?? []).join(' ');
      expect(t('company')).toBe('WORTH PROPERTIES LLC');
      expect(t('license')).toBe('CGC1530000');
      expect(p.texts.get('EZ_tb_contact')).toEqual(['(561) 555-0100', 'office@worth.test']);
      expect(p.images).toContain('EZ_tb_logo');
      expect(t('project')).toBe('GOLFVIEW KITCHEN');
      expect(t('address')).toBe('336 Golfview Rd, North Palm Beach, FL 33408');
      // AC-EZD-2109-2 (Q-0765): permit application date 06/01/2026, before 12/31/2026: the 8th Edition.
      expect(t('code_edition')).toBe('FBC 8th ed. NEC 2020');
      expect(t('scope_of_work')).toBe('Kitchen remodel');
      expect(t('owner')).toBe('Jane Smith');
      expect(t('parcel')).toBe('68-43-42-04-00-000-0010');
      expect(t('date')).toBe(rev0Date);
      expect(t('drawn')).toBe('JB');
      expect(t('revision')).toBe('REV 0');
      expect(t('sheet_of')).toBe(`${i + 1} OF ${SHEETS}`);
      // AC-EZD-2109-3: a Rev 0 PDF lists Rev 0 only, even made after Rev 1 was issued.
      expect(p.texts.get('EZ_tb_revision_no')).toEqual(['0']);
      expect(p.texts.get('EZ_tb_revision_description')).toEqual(['Permit set']);
    }
  }, 120000);

  it('AC-EZD-2109-3 every sheet of the Rev 1 PDF lists Rev 0 and Rev 1, oldest first', async () => {
    const result = await exportRev(1);
    const pages = await readPages(result.files[0]!.path);
    expect(pages).toHaveLength(SHEETS);
    for (const p of pages) {
      expect(p.texts.get('EZ_tb_revision_no')).toEqual(['0', '1']);
      expect(p.texts.get('EZ_tb_revision_date')).toEqual([
        revisionDate(issued[0]!.issuedAt),
        revisionDate(issued[1]!.issuedAt),
      ]);
      expect(p.texts.get('EZ_tb_revision_description')).toEqual(['Permit set', 'Window added']);
      expect((p.texts.get('EZ_tb_revision') ?? []).join(' ')).toBe('REV 1');
      // The seal box and the stamp area hold no text.
      expect(p.texts.has('EZ_seal')).toBe(false);
      expect(p.texts.has('EZ_stamp')).toBe(false);
    }
  }, 120000);

  it('AC-EZD-2109-4 the client sheet images of the Rev 0 set sent show the title block values of its PDF pages', async () => {
    seen.pdf.length = 0;
    seen.images.length = 0;
    await exportRev(0);
    const pdfPages = new Map(seen.pdf.flat().map((s) => [s.number, s.titleBlock?.values as TitleBlockValues]));
    expect(pdfPages.size).toBe(SHEETS);

    const sql = harnessSql();
    const [pkg] = await sql<{ id: string }[]>`
      insert into public.sent_package
        (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at, sheet_set_kind, created_by)
      values (${tA}::uuid, ${pA}::uuid, ${issued[0]!.modelVersionId}::uuid, 'client', '["jo@example.com"]'::jsonb,
        ${newClientToken().hash}, now() + interval '30 days', 'permit', ${userId}::uuid)
      returning id`;
    sentIds.push(pkg!.id);
    const handler = getHandlers().client_sheet_images!;
    let state: unknown = null;
    for (;;) {
      const outcome = await handler.run({
        job: { id: randomUUID(), tenant_id: tA, project_id: pA, kind: 'client_sheet_images', attempts: 1 },
        payload: handler.payload.parse({ sentPackageId: pkg!.id }),
        state,
        progress: async () => {},
        timeLeft: () => Number.MAX_SAFE_INTEGER,
        sleep: async () => {},
        signal: new AbortController().signal,
      } as never);
      if ('done' in outcome) break;
      state = outcome.continue;
    }
    expect(seen.images).toHaveLength(SHEETS);
    for (const image of seen.images) {
      const values = image.titleBlock?.values as TitleBlockValues;
      expect(values).toEqual(pdfPages.get(image.number));
      expect(values.projectName).toBe('Golfview kitchen');
      expect(values.revisions.map((r) => r.no)).toEqual(['0']);
    }
  }, 120000);
});
