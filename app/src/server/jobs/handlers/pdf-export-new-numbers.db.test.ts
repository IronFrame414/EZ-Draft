// EZD-3075b (AC-EZD-3075b-1, -2; spec "Sheets and export" changed by audit decision 2; ticket record "A-1 draws
// today's Existing view, A-2 today's Proposed view and D-1 today's Demo view"): the permit PDF of a project whose set
// was saved before the renumbering bookmarks every sheet under its new number and title, and prints the stored
// viewports on the matching sheets. The stored set puts each plan viewport at its own scale (A1.0 at 1/2", A2.0 at
// 3/8", A3.0 at 3/4"), none of them the 1/4" default, so a page printing that scale prints the stored viewport; its
// text note and keynote saved on A3.0 print on A-2.
// Expected bookmarks: the default set with no Reflected ceiling plan box (EZD-3075a list: A-0 Cover, A-1 Existing
// layout, A-2 Floor plan, A-3 Elevations, A-4 Details, D-1 Demolition plan, E-1 Electrical and lighting plan, E-2
// Panel + load calc, R-1 Finish schedule + renders, X-1 Custom). No new table or policy.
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
} from '../../../../test-harness/rls/fixtures';
import { getHandlers } from '../handlers';
import type { PdfExportPayload, PdfExportResult } from './pdf-export';

const CREATED_AT = '2026-12-29T10:00:00.000Z';
const BOOKMARKS = [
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

describe('EZD-3075b permit PDF of a set saved with the old numbers', () => {
  let release: () => Promise<void>;
  let tA = '';
  let pA = '';
  const jobIds: string[] = [];

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    const m = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, m.membershipId, ['view_projects', 'edit_model', 'create_projects']);
    const editor = await signIn(m.email);
    const made = await editor.serverDb.rpc('create_project', {
      p_name: 'Renumbered',
      p_address: '12 Old Number Rd',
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
    const vp = (sheet: string, view: string, scale: string) => ({
      id: randomUUID(),
      sheet,
      kind: 'plan',
      level: null,
      view,
      scale,
    });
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
          schema_version: CURRENT_SCHEMA_VERSION,
          data: {
            kind: 'permit',
            sheetIds: [],
            size: '24x36',
            keyPlacement: 'every_sheet',
            submittalProfileId: null,
            lastIssuedVersionId: null,
            viewports: [vp('A1.0', 'existing', '1/2'), vp('A2.0', 'demo', '3/8'), vp('A3.0', 'proposed', '3/4')],
            viewportSheets: ['A1.0', 'A2.0', 'A3.0'],
            annotations: [
              { id: randomUUID(), sheet: 'A3.0', kind: 'text', at: { x: 3, y: 3 }, text: 'Verify range clearance' },
              { id: randomUUID(), sheet: 'A3.0', kind: 'keynote', at: { x: 4, y: 4 }, number: 1, text: 'New pantry wall' },
            ],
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
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('bookmarks every sheet under its new number and prints the stored viewports and notes on their sheets', async () => {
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
    expect(result.files.map((f) => f.sheets)).toEqual([BOOKMARKS.map((b) => b.split(' ')[0])]);

    const file = await adminDb().storage.from('exports').download(result.files[0]!.path);
    if (file.error) throw file.error;
    const pdf = await getDocument({
      data: new Uint8Array(await file.data.arrayBuffer()),
      disableFontFace: true,
      useSystemFonts: false,
    }).promise;
    expect((await pdf.getOutline()).map((o) => o.title)).toEqual(BOOKMARKS);

    const pageText = async (n: number) =>
      (await (await pdf.getPage(n)).getTextContent()).items
        .map((i) => ('str' in i ? i.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ');
    // Pages follow the bookmarks: A-1 is page 2, A-2 page 3, D-1 page 6.
    const scaleOn = { 2: '1/2"', 3: '3/4"', 6: '3/8"' } as const;
    for (const [page, scale] of Object.entries(scaleOn)) {
      const text = await pageText(Number(page));
      expect([page, text.includes(`${scale} = 1'-0"`)]).toEqual([page, true]);
      expect([page, text.includes(`1/4" = 1'-0"`)]).toEqual([page, false]);
    }
    // The text note and keynote saved on A3.0 print on A-2 (page 3) with its KEYNOTES box, and on no other page.
    const a2 = await pageText(3);
    expect(a2).toContain('Verify range clearance');
    expect(a2).toContain('New pantry wall');
    for (let n = 1; n <= BOOKMARKS.length; n++) {
      if (n === 3) continue;
      const text = await pageText(n);
      expect([n, text.includes('Verify range clearance'), text.includes('New pantry wall')]).toEqual([n, false, false]);
    }
  });
});
