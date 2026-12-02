// EZD-738 on the local stack (AC-EZD-738-1 "A project with plumbing, mechanical and tile data gets the three sheets in
// its permit set PDF"; AC-EZD-738-2 "M1.0 shows the equipment, registers and duct runs, and M2.0 shows the equipment
// schedule with no load or sizing calculation"; Q-0763; vault/build/assumptions/EZD-738.md Settled "Which sheets"):
// a one-floor project with a sink and a toilet, an air handler, a condenser, a supply and a return register, a duct
// run, and a floor and a wall tile layout prints P1.0, P2.0, M1.0, M2.0 and A7.0, each bookmarked; a project with none
// of that prints none of them. No new table or policy (the job and model_object tables keep their own RLS tests).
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
import { FLOOR_ID, allTrades, base, range } from '../../../lib/sheets/trade-fixtures';
import type { StoredObject } from '@ezdraft/geometry';

const CREATED_AT = '2026-12-01T10:00:00.000Z';
const WITH_TRADES = [
  'A0.0',
  'A1.0',
  'A2.0',
  'A3.0',
  'A4.0',
  'A5.0',
  'A7.0',
  'E1.0',
  'E2.0',
  'P1.0',
  'P2.0',
  'M1.0',
  'M2.0',
  'R1.0',
];
const WITHOUT = ['A0.0', 'A1.0', 'A2.0', 'A3.0', 'A4.0', 'A5.0', 'E1.0', 'E2.0', 'R1.0'];

describe('EZD-738 plumbing, mechanical and tile sheets in the permit PDF', () => {
  let release: () => Promise<void>;
  let tA = '';
  const projects: Record<'trades' | 'none', string> = { trades: '', none: '' };
  const jobIds: { project: string; id: string }[] = [];

  async function run(projectId: string, payload: PdfExportPayload): Promise<PdfExportResult> {
    const { data, error } = await adminDb()
      .from('job')
      .insert({ tenant_id: tA, project_id: projectId, kind: 'export', payload, status: 'done', max_attempts: 3 })
      .select('id')
      .single();
    if (error) throw error;
    const id = (data as { id: string }).id;
    jobIds.push({ project: projectId, id });
    const handler = getHandlers().export!;
    const outcome = await handler.run({
      job: { id, tenant_id: tA, project_id: projectId, kind: 'export', attempts: 1, created_at: CREATED_AT },
      payload: handler.payload.parse(payload),
      state: null,
      progress: async () => {},
      timeLeft: () => Number.MAX_SAFE_INTEGER,
      sleep: async () => {},
      signal: new AbortController().signal,
    } as never);
    return (outcome as { done: PdfExportResult }).done;
  }

  async function open(path: string) {
    const { data, error } = await adminDb().storage.from('exports').download(path);
    if (error) throw error;
    return getDocument({
      data: new Uint8Array(await data.arrayBuffer()),
      disableFontFace: true,
      useSystemFonts: false,
    }).promise;
  }

  async function pageText(path: string, page: number): Promise<string> {
    const pdf = await open(path);
    return (await (await pdf.getPage(page)).getTextContent()).items
      .map((i) => ('str' in i ? i.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ');
  }

  async function makeProject(
    editor: Awaited<ReturnType<typeof signIn>>,
    name: string,
    objects: StoredObject[],
  ): Promise<string> {
    const made = await editor.serverDb.rpc('create_project', {
      p_name: name,
      p_address: '336 Golfview Rd',
      p_type: 'bath',
      p_customer_id: null as never,
      p_scope_of_work: null as never,
    });
    if (made.error) throw made.error;
    const projectId = (made.data as { project_id: string }[])[0]!.project_id;
    const [floor] = await harnessSql()<{ object_id: string }[]>`
      select object_id from public.model_object where project_id = ${projectId}::uuid and type = 'floor'`;
    const level = floor!.object_id;
    const lock = await editor.serverDb.rpc('acquire_edit_lock', { p_project: projectId, p_device_id: 'dev-a' });
    if (lock.error) throw lock.error;
    const saved = await editor.serverDb.rpc('save_objects', {
      p_project: projectId,
      p_lock_epoch: Number((lock.data as { lock_epoch: number }).lock_epoch),
      // The fixtures' floor is the project's own floor.
      p_changes: objects
        .filter((o) => o.type !== 'floor')
        .map((o) => ({
          id: o.id,
          base_seq: 0,
          deleted: false,
          type: o.type,
          schema_version: o.schema_version,
          data: JSON.parse(JSON.stringify(o.data).replaceAll(FLOOR_ID, level)),
        })),
    });
    if (saved.error) throw saved.error;
    return projectId;
  }

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    const m = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, m.membershipId, ['view_projects', 'edit_model', 'create_projects']);
    const editor = await signIn(m.email);
    projects.trades = await makeProject(editor, 'Golfview bath', allTrades());
    projects.none = await makeProject(editor, 'Golfview kitchen', [...base, range()]);
  }, 120000);

  afterAll(async () => {
    try {
      for (const { project, id } of jobIds) {
        const prefix = `${tA}/${project}/${id}`;
        const { data } = await adminDb().storage.from('exports').list(prefix, { limit: 1000 });
        const names = (data ?? []).map((o) => `${prefix}/${o.name}`);
        if (names.length > 0) await adminDb().storage.from('exports').remove(names);
      }
      if (jobIds.length > 0)
        await adminDb()
          .from('job')
          .delete()
          .in(
            'id',
            jobIds.map((j) => j.id),
          );
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('AC-EZD-738-1: the trade sheets are in the permit set PDF, each bookmarked', async () => {
    const result = await run(projects.trades, { set: 'permit' });
    expect(result.files[0]!.sheets).toEqual(WITH_TRADES);
    const pdf = await open(result.files[0]!.path);
    const outline = await pdf.getOutline();
    expect(outline.map((o) => o.title.split(' ')[0])).toEqual(WITH_TRADES);
    const page = (n: string) => pageText(result.files[0]!.path, WITH_TRADES.indexOf(n) + 1);
    // P2.0: the riser diagram with its trap sizes and the d.f.u. table (P-126: toilet 3, sink 2; both New).
    const p2 = await page('P2.0');
    // The title block prints the title in capitals.
    expect(p2).toContain('RISER DIAGRAM + FIXTURE UNITS');
    expect(p2).toContain('FIXTURE UNITS (DFU)');
    expect(p2).toContain('Toilet 3"');
    expect(p2).toContain('TOTAL DFU ADDED (NEW) 5');
    // A7.0: the tiled wall's elevation.
    const a7 = await page('A7.0');
    expect(a7).toContain('TILE LAYOUT');
    expect(a7).toContain('ELEVATION A');
  });

  it('AC-EZD-738-2: M1.0 shows the equipment, registers and duct runs; M2.0 the schedule with no load or sizing', async () => {
    const result = await run(projects.trades, { set: 'permit' });
    const page = (n: string) => pageText(result.files[0]!.path, WITH_TRADES.indexOf(n) + 1);
    const m1 = await page('M1.0');
    expect(m1).toContain('AH');
    expect(m1).toContain('CU');
    // The duct run's size label (EZD-743).
    expect(m1).toContain('8"Ø');
    const m2 = await page('M2.0');
    expect(m2).toContain('EQUIPMENT SCHEDULE');
    expect(m2).toContain('Air handler New Floor 1 24" x 24"');
    expect(m2).toContain('Condenser Existing Floor 1 30" x 30"');
    for (const word of ['BTU', 'TON', 'LOAD', 'CFM', 'SEER', 'MANUAL J', 'SIZING'])
      expect(m2.toUpperCase()).not.toContain(word);
    // The registers are on the layout, not in the equipment schedule.
    expect(m2).not.toContain('Supply');
  });

  it('a project with no plumbing, mechanical or tile data prints none of the trade sheets', async () => {
    const result = await run(projects.none, { set: 'permit' });
    expect(result.files[0]!.sheets).toEqual(WITHOUT);
  });
});
