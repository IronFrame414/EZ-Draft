// EZD-2110 AC-EZD-2110-1 to -4 on the local stack: an issued permit set's PDF prints the cover sheet A-0 (project
// block, scope of work, sheet index, general and required notes, work-area plan) and the symbol key where the set
// places it, read back page by page with pdf.js from the blocks' marked-content tags; the client sheet images of the
// set sent carry the same cover and key. Expected values come from the fixture typed below and the spec:
//   - the default permit set of a kitchen project is 9 sheets in the EZD-701 order (board S13Sheets; EZD-2109): A-0
//     Cover, A-1 Existing, D-1 Demo, A-2 Proposed, A-3 Elevations, A-4 Details, E-1 Electrical, E-2 Panel +
//     load calc, R-1 Finish schedule + renders, so the index has those 9 rows in that order;
//   - the notes (EZD-714): the company's general notes for the project's type in the order added, the profile's
//     required notes in the profile's order, a note in both listed once under required; another company's note never
//     prints (every read is filtered by the job's tenant);
//   - Q-0787 with EZD-619's hand-worked numbers: room A 240" x 252" = 420 SF holds the New wall, room B 360" x 552" =
//     1,380 SF; 420 of 1,800 SF = 23.3 %, Level 2 (the middle dot is drawn as an outline, scope-text.ts);
//   - S13 Decision 8: the default set's placement is On every sheet (lib/sheets/sheet-set.ts defaultSheetSetData), so
//     each plan sheet (A-1, D-1, A-2, E-1) prints "SYMBOLS USED ON THIS SHEET" with the symbols used ("Existing wall
//     to remain", "New wall"; packages/geometry drawing/symbol-key.ts labels) and A-0 none.
//   - AC-EZD-2110-5 (the gate passes): the gate's test step runs the app Vitest project, which takes this file and
//     pdf-export/cover-pdf.test.ts with the existing export, Sheets preview, client sheet image and page message list
//     tests (unchanged), so a gate pass includes every check of this ticket.
// No new table or policy (library_item, submittal_profile, project and model_object keep their own RLS tests).
import { randomUUID } from 'node:crypto';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { CURRENT_SCHEMA_VERSION, type Point } from '@ezdraft/geometry';
import { wallObj, roomObj } from '../../../../../packages/geometry/src/rooms/test-utils/fixtures';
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
import type { Database } from '../../db/database.types';
import { issuePermitSet } from '../../sheets/issue-revision';
import { newClientToken } from '../../sends/token';
import { getHandlers } from '../handlers';
import type { PdfExportPayload, PdfExportResult } from './pdf-export';

type Seen = { number: string; cover?: unknown; symbolKey?: unknown };
const seen = vi.hoisted(() => ({ pdf: [] as { number: string; cover?: unknown; symbolKey?: unknown }[][], images: [] as { number: string; cover?: unknown; symbolKey?: unknown }[] }));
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
  sheetImages: async (_size: unknown, sheet: { number: string }) => {
    seen.images.push(sheet);
    const img = { bytes: Buffer.from('img'), width: 2400, height: 1600 };
    return { full: img, thumb: { ...img, width: 400, height: 267 } };
  },
}));

const BASE = ['view_projects', 'create_projects', 'edit_model', 'issue_permit_sets', 'issue_revisions'] as const;
// EZD-3075a: the new numbers, titles and order.
const INDEX = [
  'A-0 Cover',
  'A-1 Existing layout',
  'A-2 Floor plan',
  'A-3 Elevations',
  'A-4 Details',
  'D-1 Demolition plan',
  'E-1 Electrical and lighting plan',
  'E-2 Panel + load calc',
  'R-1 Finish schedule + renders',
  'X-1 Custom',
];
const PLAN_SHEETS = new Set(['A-1', 'A-2', 'D-1', 'E-1']);
// Two text items on one line closer than this are one printed string (pdf.js splits at spaces; an outlined dot leaves
// a gap of about its width).
const JOIN_GAP_PT = 6;

const rect = (w: number, d: number, x = 0, y = 0): Point[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + d },
  { x, y: y + d },
];

type TextItem = { type?: string; tag?: string; str?: string; transform?: number[]; width?: number };

async function readPages(path: string): Promise<Map<string, string[]>[]> {
  const { data, error } = await adminDb().storage.from('exports').download(path);
  if (error) throw error;
  const pdf = await getDocument({
    data: new Uint8Array(await data.arrayBuffer()),
    disableFontFace: true,
    useSystemFonts: false,
  }).promise;
  const out: Map<string, string[]>[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const content = await (await pdf.getPage(i)).getTextContent({ includeMarkedContent: true });
    const stack: string[] = [];
    const texts = new Map<string, string[]>();
    let last: { tag: string; y: number; end: number } | null = null;
    for (const item of content.items as TextItem[]) {
      if (item.type === 'beginMarkedContent' || item.type === 'beginMarkedContentProps') stack.push(item.tag ?? '');
      else if (item.type === 'endMarkedContent') stack.pop();
      else if (typeof item.str === 'string' && item.str !== '') {
        const tag = stack[stack.length - 1] ?? '';
        const x = item.transform?.[4] ?? 0;
        const y = item.transform?.[5] ?? 0;
        const list = texts.get(tag) ?? [];
        const joins = last !== null && last.tag === tag && Math.abs(last.y - y) < 0.5 && x - last.end < JOIN_GAP_PT;
        if (joins && list.length > 0) list[list.length - 1] += ` ${item.str}`;
        else list.push(item.str);
        texts.set(tag, list);
        last = { tag, y, end: x + (item.width ?? 0) };
      }
    }
    out.push(
      new Map([...texts].map(([k, v]) => [k, v.map((s) => s.replace(/\s+/g, ' ').trim()).filter((s) => s !== '')])),
    );
  }
  return out;
}

describe('EZD-2110 permit set PDF cover sheet and symbol key (database)', () => {
  let release: () => Promise<void>;
  let tA = '';
  let tB = '';
  let pA = '';
  let userId = '';
  let profileId = '';
  let editor: Session;
  const jobIds: string[] = [];
  const sentIds: string[] = [];
  let issued: { revNo: number; modelVersionId: string } | null = null;

  const db = () => editor.serverDb as unknown as SupabaseClient<Database>;

  async function exportRev0(): Promise<PdfExportResult> {
    const payload: PdfExportPayload = { set: 'permit', revision: 0, modelVersionId: issued!.modelVersionId };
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

  async function addNote(tenant: string, name: string, group: 'general' | 'code'): Promise<string> {
    const { data, error } = await adminDb()
      .from('library_item')
      .insert({ tenant_id: tenant, kind: 'note', name, data: { group, projectTypes: ['kitchen'] } })
      .select('id')
      .single();
    if (error) throw error;
    return data.id;
  }

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    tB = await createTenant();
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

    // Notes, in the order added: two general, one code note the profile requires, and a general note the profile also
    // requires (listed once, under required). Company B's kitchen note must never print.
    await addNote(tA, 'Verify all dimensions in the field', 'general');
    const both = await addNote(tA, 'Protect existing finishes', 'general');
    const code = await addNote(tA, 'Smoke alarms per FBC R314', 'code');
    await addNote(tB, 'Other company note', 'general');
    const profile = await adminDb()
      .from('submittal_profile')
      .insert({
        tenant_id: tA,
        is_default: false,
        department: 'Cover test',
        file_split: 'combined',
        naming_template: '{address} {description}',
        revision_naming: 'version_in_name',
        required_notes: [code, both],
      })
      .select('id')
      .single();
    if (profile.error) throw profile.error;
    profileId = profile.data.id;
    const linked = await adminDb().from('project').update({ submittal_profile_id: profileId }).eq('id', pA);
    if (linked.error) throw linked.error;

    const sql = harnessSql();
    const [floor] = await sql<{ object_id: string }[]>`
      select object_id from public.model_object where project_id = ${pA}::uuid and type = 'floor'`;
    const level = floor!.object_id;
    // Room A's four walls, the first New; room A and room B (no walls), all on the project's floor.
    const corners = rect(240, 252);
    const walls = corners.map((p, i) => {
      const w = wallObj(randomUUID(), p, corners[(i + 1) % 4]!, 'right', level);
      return { ...w, data: { ...w.data, status: i === 0 ? 'new' : 'existing' } };
    });
    const rooms = [roomObj(randomUUID(), rect(240, 252), 'Kitchen', level), roomObj(randomUUID(), rect(360, 552, 600, 0), 'Living', level)];
    const lock = await editor.serverDb.rpc('acquire_edit_lock', { p_project: pA, p_device_id: 'dev-2110' });
    if (lock.error) throw lock.error;
    const saved = await editor.serverDb.rpc('save_objects', {
      p_project: pA,
      p_lock_epoch: Number((lock.data as { lock_epoch: number }).lock_epoch),
      p_changes: [...walls, ...rooms].map((o) => ({
        id: o.id,
        base_seq: 0,
        deleted: false,
        type: o.type,
        schema_version: CURRENT_SCHEMA_VERSION,
        data: o.data,
      })) as never,
    });
    if (saved.error) throw saved.error;
    const r = await issuePermitSet(db(), { projectId: pA, description: null, electrical: null, ip: null });
    if (!r.ok) throw new Error(r.code);
    issued = { revNo: r.revNo, modelVersionId: r.modelVersionId };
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
      if (jobIds.length > 0) await adminDb().from('job').delete().in('id', jobIds);
      if (pA) await adminDb().from('project').update({ submittal_profile_id: null }).eq('id', pA);
      if (profileId) await adminDb().from('submittal_profile').delete().eq('id', profileId);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('AC-EZD-2110-1, -2, -3 page 1 is A-0 with the cover blocks; the plan sheets print the key', async () => {
    const result = await exportRev0();
    expect(result.files).toHaveLength(1);
    const pages = await readPages(result.files[0]!.path);
    expect(pages).toHaveLength(INDEX.length);
    const cover = pages[0]!;
    expect(cover.get('EZ_cover_name')).toEqual(['Golfview kitchen']);
    expect(cover.get('EZ_cover_project')?.[0]).toBe('336 Golfview Rd, North Palm Beach, FL 33408');
    expect(cover.get('EZ_cover_scope')).toEqual(['SCOPE OF WORK', 'Kitchen remodel']);
    expect(cover.get('EZ_cover_index')).toEqual(['SHEET INDEX', ...INDEX]);
    expect(cover.get('EZ_cover_general')).toEqual(['GENERAL NOTES', '1. Verify all dimensions in the field']);
    expect(cover.get('EZ_cover_required')).toEqual([
      'REQUIRED NOTES',
      '1. Smoke alarms per FBC R314',
      '2. Protect existing finishes',
    ]);
    expect([...cover.values()].flat().join(' ')).not.toContain('Other company note');
    // AC-EZD-2110-2: the work-area plan with the code check's numbers.
    expect(cover.get('EZ_cover_work_area_note')).toEqual(['Work area 420 SF of 1,800 SF (23.3%) Alteration level 2']);
    // AC-EZD-2110-3: On every sheet (the default set): each plan sheet keys the symbols used; the cover has no key.
    expect(cover.has('EZ_symbol_key')).toBe(false);
    for (const [i, p] of pages.entries()) {
      const number = INDEX[i]!.split(' ')[0]!;
      if (!PLAN_SHEETS.has(number)) {
        expect(p.has('EZ_symbol_key_heading')).toBe(false);
        continue;
      }
      expect(p.get('EZ_symbol_key_heading')).toEqual(['SYMBOLS USED ON THIS SHEET']);
      // EZD-2177: each sheet keys the statuses its view draws; the Existing and Demo views draw no new wall.
      expect(p.get('EZ_symbol_key_row')).toEqual(
        number === 'A-1' || number === 'D-1' ? ['Existing wall to remain'] : ['Existing wall to remain', 'New wall'],
      );
    }
  }, 120000);

  it('AC-EZD-2110-4 the client sheet images of the set sent carry the cover and key of its PDF pages', async () => {
    seen.pdf.length = 0;
    seen.images.length = 0;
    await exportRev0();
    const pdfPages = new Map(seen.pdf.flat().map((s: Seen) => [s.number, s]));
    expect(pdfPages.get('A-0')?.cover).toBeDefined();

    const sql = harnessSql();
    const [pkg] = await sql<{ id: string }[]>`
      insert into public.sent_package
        (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at, sheet_set_kind, created_by)
      values (${tA}::uuid, ${pA}::uuid, ${issued!.modelVersionId}::uuid, 'client', '["jo@example.com"]'::jsonb,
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
    expect(seen.images).toHaveLength(INDEX.length);
    for (const image of seen.images as Seen[]) {
      const page = pdfPages.get(image.number)!;
      expect(image.cover).toEqual(page.cover);
      expect(image.symbolKey).toEqual(page.symbolKey);
    }
    expect((seen.images as Seen[]).find((s) => s.number === 'A-0')?.cover).toBeDefined();
  }, 120000);

  // EZD-2176 (09h Key "each set shows only the symbols and abbreviations used"): the export reads the job's company
  // abbreviations for the key's ABBREVIATIONS list, by name, and never another company's.
  it("EZD-2176 the print reads the job tenant's abbreviations only", async () => {
    const { readAbbreviations } = await import('../pdf-export/cover-print');
    const tB = await createTenant();
    const add = (tenant: string, name: string, meaning: string) =>
      harnessSql()`insert into public.library_item (tenant_id, kind, name, data)
        values (${tenant}::uuid, 'abbreviation', ${name}, ${JSON.stringify({ meaning })}::text::jsonb)`;
    await add(tA, 'WP', 'Weatherproof');
    await add(tA, 'GFCI', 'Ground-fault circuit interrupter');
    await add(tB, 'OTHERCO', 'Other company only');
    expect(await readAbbreviations(adminDb() as SupabaseClient<Database>, tA)).toEqual([
      { name: 'GFCI', meaning: 'Ground-fault circuit interrupter' },
      { name: 'WP', meaning: 'Weatherproof' },
    ]);
    expect(await readAbbreviations(adminDb() as SupabaseClient<Database>, tB)).toEqual([
      { name: 'OTHERCO', meaning: 'Other company only' },
    ]);
  });
});
