// EZD-727 on the local stack (phase-07 EZD-727 "one automated export test per department row in Department submittal
// rules (Palm Beach County, West Palm Beach, Boca Raton, Broward, Fort Lauderdale, Coral Springs) that checks file
// count, names, flattening, stamp box and the minimum-scale warning"; AC-EZD-727-1, -2; S15c; 08 Department submittal
// rules; vault/build/assumptions/EZD-727.md Settled "Numbers for the six department tests").
//
// Expected values come from the 08 table and the settled row: PBC one file per sheet, 10 MB, names <= 80, same name;
// West Palm Beach one file per consultant (discipline), ALL CAPS <= 30; Boca one flattened PDF per sheet named by its
// sheet number ("A1.0.pdf"); Broward one file per trade, 99 MB, minimum 3/16" = 1'-0" so a 1/8" plan viewport warns;
// Fort Lauderdale one combined flattened file with a TOC sheet and a 6" x 2" stamp box top left (432 x 144 pt); Coral
// Springs one flattened file per discipline. The default permit set of a project with no Reflected ceiling plan box is
// A-0 A-1 D-1 A-2 A-3 A-4 E-1 E-2 R-1 (EZD-701) in the groups Architectural, Electrical, Renderings (S13).
// "Flattened" is no optional content dictionary (/OCProperties) and no annotations (/Annots). The S15c default stamp
// box is 3" x 3" (216 x 216 pt). The 24x36 page is 2592 x 1728 pt. No new table or policy: submittal_profile, project,
// job and model_object keep their own RLS tests.
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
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
import type { Database } from '../../db/database.types';
import type { PermissionContext } from '../../permissions/context';
import { loadIssueChecklist } from '../../sheets/issue-checklist';
import { getHandlers } from '../handlers';
import type { PdfExportPayload, PdfExportResult } from './pdf-export';

const SHEETS = ['A-0', 'A-1', 'A-2', 'A-3', 'A-4', 'D-1', 'E-1', 'E-2', 'R-1', 'X-1'];
const CREATED_AT = '2026-11-30T10:00:00.000Z';
const PAGE = { width: 2592, height: 1728 };

type ProfileRow = {
  department: string;
  file_split: 'combined' | 'per_discipline' | 'per_sheet';
  naming_template: string;
  max_file_mb?: number | null;
  naming_max_length?: number | null;
  naming_upper?: boolean;
  revision_naming?: 'version_in_name' | 'same_name';
  flatten?: boolean;
  toc_sheet?: boolean;
  stamp_box_width_in?: number;
  stamp_box_height_in?: number;
  stamp_box_position?: 'bottom_right' | 'bottom_left' | 'top_right' | 'top_left';
  resubmittal_mode?: 'changed_sheets' | 'full_set_narrative';
  transmittal?: boolean;
  min_scale_in_per_ft?: number | null;
};

// The six department rows of 08, as submittal profiles.
const PBC: ProfileRow = {
  department: 'Palm Beach County',
  file_split: 'per_sheet',
  naming_template: '{address} {description}',
  max_file_mb: 10,
  naming_max_length: 80,
  revision_naming: 'same_name',
};
const WPB: ProfileRow = {
  department: 'West Palm Beach',
  file_split: 'per_discipline',
  naming_template: '{address} {discipline}',
  naming_max_length: 30,
  naming_upper: true,
  revision_naming: 'same_name',
  resubmittal_mode: 'changed_sheets',
};
const BOCA: ProfileRow = {
  department: 'Boca Raton',
  file_split: 'per_sheet',
  naming_template: '{sheet}',
  revision_naming: 'same_name',
  flatten: true,
  transmittal: true,
};
const BROWARD: ProfileRow = {
  department: 'Broward County',
  file_split: 'per_discipline',
  naming_template: '{address} {discipline}',
  max_file_mb: 99,
  min_scale_in_per_ft: 0.1875,
};
const FTL: ProfileRow = {
  department: 'Fort Lauderdale',
  file_split: 'combined',
  naming_template: 'BLD-PLANS {address}',
  revision_naming: 'same_name',
  flatten: true,
  toc_sheet: true,
  stamp_box_width_in: 6,
  stamp_box_height_in: 2,
  stamp_box_position: 'top_left',
  resubmittal_mode: 'changed_sheets',
};
const CORAL: ProfileRow = {
  department: 'Coral Springs',
  file_split: 'per_discipline',
  naming_template: '{address} {discipline}',
  revision_naming: 'same_name',
  flatten: true,
  resubmittal_mode: 'full_set_narrative',
};

type Person = { appUserId: string; membershipId: string; email: string };
const ctxOf = (m: Person): PermissionContext => ({
  appUserId: m.appUserId,
  membershipId: m.membershipId,
  scope: 'all',
  permissions: new Set(['view_projects', 'edit_model']),
  listedProjectIds: new Set<string>(),
});

type M = number[];
const mult = (a: M, b: M): M => [
  a[0]! * b[0]! + a[2]! * b[1]!,
  a[1]! * b[0]! + a[3]! * b[1]!,
  a[0]! * b[2]! + a[2]! * b[3]!,
  a[1]! * b[2]! + a[3]! * b[3]!,
  a[0]! * b[4]! + a[2]! * b[5]! + a[4]!,
  a[1]! * b[4]! + a[3]! * b[5]! + a[5]!,
];
const apply = (m: M, x: number, y: number): [number, number] => [
  m[0]! * x + m[2]! * y + m[4]!,
  m[1]! * x + m[3]! * y + m[5]!,
];
const tagOf = (arg: unknown): string | null =>
  typeof arg === 'string' ? arg : ((arg as { name?: string } | null)?.name ?? null);

type Box = { minX: number; minY: number; maxX: number; maxY: number };

// The bounds, in PDF points (y up), of the path drawn inside the /EZ_stamp marked-content sequence of a page.
function stampBounds(opList: { fnArray: number[]; argsArray: unknown[][] }): Box | null {
  let ctm: M = [1, 0, 0, 1, 0, 0];
  const stack: M[] = [];
  const tags: (string | null)[] = [];
  let box: Box | null = null;
  const add = ([x, y]: [number, number]) => {
    box = box
      ? { minX: Math.min(box.minX, x), minY: Math.min(box.minY, y), maxX: Math.max(box.maxX, x), maxY: Math.max(box.maxY, y) }
      : { minX: x, minY: y, maxX: x, maxY: y };
  };
  opList.fnArray.forEach((fn, i) => {
    const args = opList.argsArray[i] as unknown[];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
    else if (fn === OPS.transform) ctm = mult(ctm, args as M);
    else if (fn === OPS.beginMarkedContent || fn === OPS.beginMarkedContentProps) tags.push(tagOf(args[0]));
    else if (fn === OPS.endMarkedContent) tags.pop();
    else if (fn === OPS.constructPath && tags.includes('EZ_stamp')) {
      const [, [buffer]] = args as [number, [ArrayLike<number> | undefined]];
      if (!buffer) return;
      for (let k = 0; k < buffer.length; ) {
        const code = buffer[k++];
        if (code === 0 || code === 1) {
          add(apply(ctm, buffer[k]!, buffer[k + 1]!));
          k += 2;
        } else if (code === 2) k += 6;
        else if (code === 3) k += 4;
      }
    }
  });
  return box;
}

const latin1 = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1');

describe('EZD-727 submittal profile enforcement at export', () => {
  let release: () => Promise<void>;
  let tA = '';
  let pA = '';
  let editor: Session;
  let member: Person;
  const jobIds: string[] = [];
  const profileIds = new Map<string, string>();

  async function useProfile(row: ProfileRow): Promise<void> {
    let id = profileIds.get(row.department);
    if (id === undefined) {
      const { data, error } = await adminDb()
        .from('submittal_profile')
        .insert({ tenant_id: tA, is_default: false, ...row })
        .select('id')
        .single();
      if (error) throw error;
      id = (data as { id: string }).id;
      profileIds.set(row.department, id);
    }
    const { error } = await adminDb().from('project').update({ submittal_profile_id: id }).eq('id', pA);
    if (error) throw error;
  }

  async function exportPermit(): Promise<{ id: string; result: PdfExportResult }> {
    const payload: PdfExportPayload = { set: 'permit' };
    const { data, error } = await adminDb()
      .from('job')
      .insert({ tenant_id: tA, project_id: pA, kind: 'export', payload, status: 'done', max_attempts: 3 })
      .select('id')
      .single();
    if (error) throw error;
    const id = (data as { id: string }).id;
    jobIds.push(id);
    const handler = getHandlers().export!;
    const outcome = await handler.run({
      job: { id, tenant_id: tA, project_id: pA, kind: 'export', attempts: 1, created_at: CREATED_AT },
      payload: handler.payload.parse(payload),
      state: null,
      progress: async () => {},
      timeLeft: () => Number.MAX_SAFE_INTEGER,
      sleep: async () => {},
      signal: new AbortController().signal,
    } as never);
    const result = (outcome as { done: PdfExportResult }).done;
    expect(handler.result.parse(result)).toEqual(result);
    return { id, result };
  }

  async function bytesAt(path: string): Promise<Uint8Array> {
    const { data, error } = await adminDb().storage.from('exports').download(path);
    if (error) throw error;
    return new Uint8Array(await data.arrayBuffer());
  }

  const load = (bytes: Uint8Array) =>
    getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false }).promise;

  async function firstSheetStamp(bytes: Uint8Array, pageNo = 1): Promise<Box> {
    const doc = await load(bytes);
    const page = await doc.getPage(pageNo);
    const [x, y, w, h] = page.view as number[];
    expect([w! - x!, h! - y!]).toEqual([PAGE.width, PAGE.height]);
    const box = stampBounds(await page.getOperatorList());
    expect(box).not.toBeNull();
    return box!;
  }

  const expectFlat = (bytes: Uint8Array) => {
    const raw = latin1(bytes);
    expect(raw).not.toContain('/OCProperties');
    expect(raw).not.toContain('/Annots');
  };

  // The S15c default stamp box: 3" x 3" in the title block (216 x 216 pt).
  const expectDefaultStamp = (b: Box) => {
    expect(b.maxX - b.minX).toBeCloseTo(216, 0);
    expect(b.maxY - b.minY).toBeCloseTo(216, 0);
  };

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    const m = await createMember({ tenantId: tA, scope: 'all' });
    member = m as unknown as Person;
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
    const lock = await editor.serverDb.rpc('acquire_edit_lock', { p_project: pA, p_device_id: 'dev-727' });
    if (lock.error) throw lock.error;
    // A 12'-0" wall, and the permit set with its Proposed plan (A-2) at 1/8" = 1'-0".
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
        {
          id: randomUUID(),
          base_seq: 0,
          deleted: false,
          type: 'sheet_set',
          schema_version: 1,
          data: {
            kind: 'permit',
            sheetIds: [],
            size: '24x36',
            keyPlacement: 'every_sheet',
            submittalProfileId: null,
            lastIssuedVersionId: null,
            viewports: [
              { id: randomUUID(), sheet: 'A-2', kind: 'plan', level: null, view: 'proposed', scale: '1/8' },
            ],
            viewportSheets: ['A-2'],
          },
        },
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
      if (pA) await adminDb().from('project').update({ submittal_profile_id: null }).eq('id', pA);
      if (profileIds.size > 0) await adminDb().from('submittal_profile').delete().in('id', [...profileIds.values()]);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('AC-EZD-727-1 Boca Raton: one flattened PDF per sheet, named by its sheet number', async () => {
    await useProfile(BOCA);
    const { result } = await exportPermit();
    expect(result.files.map((f) => f.name)).toEqual(SHEETS.map((s) => `${s}.pdf`));
    expect(result.files.map((f) => f.sheets)).toEqual(SHEETS.map((s) => [s]));
    expect(result.warnings).toBeUndefined();
    for (const f of result.files) {
      const bytes = await bytesAt(f.path);
      expectFlat(bytes);
      expect((await load(bytes)).numPages).toBe(1);
    }
    expectDefaultStamp(await firstSheetStamp(await bytesAt(result.files[1]!.path)));
  }, 120000);

  it('Palm Beach County: one file per sheet, names within 80 characters with no revision, under 10 MB', async () => {
    await useProfile(PBC);
    const { result } = await exportPermit();
    expect(result.files.map((f) => f.name)).toEqual(SHEETS.map((s) => `336 Golfview Rd buildingplans ${s}.pdf`));
    expect(result.files.every((f) => f.name.length <= 80)).toBe(true);
    expect(result.warnings).toBeUndefined();
    for (const f of result.files) {
      const bytes = await bytesAt(f.path);
      expect(bytes.length).toBeLessThanOrEqual(10_000_000);
      expect((await load(bytes)).numPages).toBe(1);
    }
    expectDefaultStamp(await firstSheetStamp(await bytesAt(result.files[0]!.path)));
  }, 120000);

  it('West Palm Beach: one file per consultant, ALL CAPS within 30 characters', async () => {
    await useProfile(WPB);
    const { result } = await exportPermit();
    // "336 Golfview Rd Architectural" + ".pdf" is 33: the name is cut to 26 before ".pdf".
    expect(result.files.map((f) => f.name)).toEqual([
      '336 GOLFVIEW RD ARCHITECTU.pdf',
      '336 GOLFVIEW RD ELECTRICAL.pdf',
      '336 GOLFVIEW RD RENDERINGS.pdf',
    ]);
    expect(result.files.every((f) => f.name.length <= 30)).toBe(true);
    expect(result.files.map((f) => f.sheets)).toEqual([
      // EZD-3075a: D-1 and X-1 file with the Architectural sheets.
      ['A-0', 'A-1', 'A-2', 'A-3', 'A-4', 'D-1', 'X-1'],
      ['E-1', 'E-2'],
      ['R-1'],
    ]);
    const bytes = await bytesAt(result.files[0]!.path);
    expect((await load(bytes)).numPages).toBe(7);
    expectDefaultStamp(await firstSheetStamp(bytes));
  }, 120000);

  it('AC-EZD-727-2 Broward: one file per trade; the issue checklist warns on the 1/8" plan viewport', async () => {
    await useProfile(BROWARD);
    const { result } = await exportPermit();
    expect(result.files.map((f) => f.name)).toEqual([
      '336 Golfview Rd Architectural Rev 0.pdf',
      '336 Golfview Rd Electrical Rev 0.pdf',
      '336 Golfview Rd Renderings Rev 0.pdf',
    ]);
    for (const f of result.files) expect((await bytesAt(f.path)).length).toBeLessThanOrEqual(99_000_000);
    expectDefaultStamp(await firstSheetStamp(await bytesAt(result.files[0]!.path)));

    const read = await loadIssueChecklist(
      editor.serverDb as unknown as SupabaseClient<Database>,
      pA,
      ctxOf(member),
      { appUserId: member.appUserId, email: member.email },
    );
    expect(read).not.toBeNull();
    expect(read!.facts.scale).toMatchObject({
      profile: 'Broward County',
      minimum: 0.1875,
      below: [{ sheet: 'A-2', scale: '1/8' }],
    });
    const row = read!.checklist.rows.find((r) => r.id === 'plan_scale');
    expect(row).toEqual({
      id: 'plan_scale',
      status: 'warning',
      detail: { profile: 'Broward County', minimum: 0.1875, sheets: ['A-2'], scales: ['1/8'] },
      link: null,
    });
    expect(read!.checklist.gates).not.toContain('plan_scale');
  }, 120000);

  it('a profile with no minimum scale shows no Plan scale row', async () => {
    await useProfile(PBC);
    const read = await loadIssueChecklist(
      editor.serverDb as unknown as SupabaseClient<Database>,
      pA,
      ctxOf(member),
      { appUserId: member.appUserId, email: member.email },
    );
    expect(read!.facts.scale).toBeUndefined();
    expect(read!.checklist.rows.some((r) => r.id === 'plan_scale')).toBe(false);
  }, 120000);

  it('Fort Lauderdale: one combined flattened file with a TOC sheet and the 6" x 2" stamp box top left', async () => {
    await useProfile(FTL);
    const { result } = await exportPermit();
    expect(result.files.map((f) => f.name)).toEqual(['BLD-PLANS 336 Golfview Rd.pdf']);
    expect(result.files[0]!.sheets).toEqual(SHEETS);
    const bytes = await bytesAt(result.files[0]!.path);
    expectFlat(bytes);
    const doc = await load(bytes);
    // The TOC sheet, then the nine sheets.
    expect(doc.numPages).toBe(SHEETS.length + 1);
    const toc = (await (await doc.getPage(1)).getTextContent()).items.map((i) => ('str' in i ? i.str : '')).join(' ');
    for (const s of SHEETS) expect(toc).toContain(s);
    const outline = (await doc.getOutline()) ?? [];
    expect(outline.map((o) => o.title.split(' ')[0])).toEqual(['Sheet', ...SHEETS]);
    // 6" x 2" = 432 x 144 pt, top left of the page (PDF y up).
    const b = await firstSheetStamp(bytes, 2);
    expect(b.maxX - b.minX).toBeCloseTo(432, 0);
    expect(b.maxY - b.minY).toBeCloseTo(144, 0);
    expect(b.minX).toBeLessThan(PAGE.width / 4);
    expect(b.maxY).toBeGreaterThan((PAGE.height * 3) / 4);
  }, 120000);

  it('Coral Springs: one flattened file per discipline', async () => {
    await useProfile(CORAL);
    const { result } = await exportPermit();
    expect(result.files.map((f) => f.name)).toEqual([
      '336 Golfview Rd Architectural.pdf',
      '336 Golfview Rd Electrical.pdf',
      '336 Golfview Rd Renderings.pdf',
    ]);
    for (const f of result.files) expectFlat(await bytesAt(f.path));
    expectDefaultStamp(await firstSheetStamp(await bytesAt(result.files[1]!.path)));
  }, 120000);

  it('a file over the max size splits by whole sheets, warns on a sheet that alone is over it, and the checklist shows it', async () => {
    // 0.01 MB = 10,000 bytes: every one-sheet file is over it (its embedded fonts alone are larger).
    await useProfile({ ...CORAL, department: 'Tiny limit', file_split: 'combined', max_file_mb: 0.01 });
    const { id, result } = await exportPermit();
    expect(result.files.map((f) => f.name)).toEqual(
      SHEETS.map((_, i) => `336 Golfview Rd part ${i + 1}.pdf`),
    );
    expect(result.files.map((f) => f.key)).toEqual(SHEETS.map((_, i) => `combined-part-${i + 1}`));
    expect(result.files.map((f) => f.sheets)).toEqual(SHEETS.map((s) => [s]));
    expect(result.warnings?.map((w) => [w.file, w.limitMb, w.profile])).toEqual(
      SHEETS.map((_, i) => [`336 Golfview Rd part ${i + 1}.pdf`, 0.01, 'Tiny limit']),
    );
    for (const [i, w] of (result.warnings ?? []).entries()) {
      const bytes = await bytesAt(result.files[i]!.path);
      expect(w.mb).toBe(Math.round((bytes.length / 1_000_000) * 10) / 10);
    }

    // The job ends with this result; the checklist reads it.
    const done = await adminDb().from('job').update({ result }).eq('id', id);
    if (done.error) throw done.error;
    const read = await loadIssueChecklist(
      editor.serverDb as unknown as SupabaseClient<Database>,
      pA,
      ctxOf(member),
      { appUserId: member.appUserId, email: member.email },
    );
    const row = read!.checklist.rows.find((r) => r.id === 'file_size');
    expect(row?.status).toBe('warning');
    expect(row?.detail.files).toEqual(result.files.map((f) => f.name));
    expect(read!.checklist.gates).not.toContain('file_size');
  }, 180000);

  it('the table takes a pattern with {sheet} and no {address}, and refuses one with neither', async () => {
    const ok = await adminDb()
      .from('submittal_profile')
      .insert({ tenant_id: tA, is_default: false, department: 'Sheet only', naming_template: '{sheet}' })
      .select('id')
      .single();
    expect(ok.error).toBeNull();
    profileIds.set('Sheet only', (ok.data as { id: string }).id);
    const bad = await adminDb()
      .from('submittal_profile')
      .insert({ tenant_id: tA, is_default: false, department: 'No address', naming_template: '{description} {rev}' });
    expect(bad.error?.code).toBe('23514');
  });
});
