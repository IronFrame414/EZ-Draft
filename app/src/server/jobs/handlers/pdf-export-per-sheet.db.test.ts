// EZD-723 on the local stack (AC-EZD-723-1 "A 10-sheet set downloads as 10 named PDFs at 24x36, each with the version
// in its name"; 08 Submittal profile settings 2 "Download options: one PDF per set (default) or one page at a time";
// assumptions EZD-723 Settled rows "Per-sheet file names", "AC-EZD-723-1 'version in its name'", "Sizes"): with the
// Output choice One page at a time (`split: 'sheet'`), one export run of a 10-sheet permit set writes 10 PDFs, one
// page each at 24x36 (2592 x 1728 pt), each named "<address> buildingplans <sheet> Rev 0.pdf". The project's profile
// is set to "Version in file name" with a combined split, so the choice overrides the profile's split. Expected values:
// the address typed at create, 08's "buildingplans", Rev 0 for a set never issued (S13 Validation "Numbering"), and
// the 10 sheets of the EZD-701 default set as renumbered by EZD-3075a (A-0 to A-4, D-1, E-1, E-2, R-1, X-1), with the
// Reflected ceiling plan box ticked, which adds no sheet since EZD-3090a removed the RCP sheet. No new table or policy (job, project, submittal_profile and model_object keep their
// own RLS tests).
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
import { defaultSheetSetData } from '../../../lib/sheets/sheet-set';
import { getHandlers } from '../handlers';
import type { PdfExportPayload, PdfExportResult } from './pdf-export';

const CREATED_AT = '2026-12-02T10:00:00.000Z';
const TEN_SHEETS = ['A-0', 'A-1', 'A-2', 'A-3', 'A-4', 'D-1', 'E-1', 'E-2', 'R-1', 'X-1'];
const ARCH_D = [0, 0, 2592, 1728];

describe('EZD-723 Download one page at a time', () => {
  let release: () => Promise<void>;
  let tA = '';
  let pA = '';
  let profileId = '';
  const jobIds: string[] = [];

  async function run(payload: PdfExportPayload): Promise<{ id: string; result: PdfExportResult }> {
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
    return { id, result: (outcome as { done: PdfExportResult }).done };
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
    const m = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, m.membershipId, ['view_projects', 'edit_model', 'create_projects']);
    const editor = await signIn(m.email);
    const made = await editor.serverDb.rpc('create_project', {
      p_name: 'Golfview',
      p_address: '336 Golfview Rd',
      p_type: 'kitchen',
      p_customer_id: null as never,
      p_scope_of_work: null as never,
    });
    if (made.error) throw made.error;
    pA = (made.data as { project_id: string }[])[0]!.project_id;
    await harnessSql()`update public.project set scope_trades = array['rcp'] where id = ${pA}::uuid`;
    const profile = await adminDb()
      .from('submittal_profile')
      .insert({
        tenant_id: tA,
        is_default: false,
        department: 'Version kept',
        file_split: 'combined',
        naming_template: '{address} {description}',
        revision_naming: 'version_in_name',
      })
      .select('id')
      .single();
    if (profile.error) throw profile.error;
    profileId = (profile.data as { id: string }).id;
    const linked = await adminDb().from('project').update({ submittal_profile_id: profileId }).eq('id', pA);
    if (linked.error) throw linked.error;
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
        {
          // EZD-3088a: a new permit set is 11x17 now; this project's set is saved at 24x36, the paper this test reads.
          id: randomUUID(),
          base_seq: 0,
          deleted: false,
          type: 'sheet_set',
          schema_version: CURRENT_SCHEMA_VERSION,
          data: { ...defaultSheetSetData('permit'), size: '24x36' },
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
      if (profileId) await adminDb().from('submittal_profile').delete().eq('id', profileId);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('AC-EZD-723-1 a 10-sheet set downloads as 10 named PDFs at 24x36, each with the version in its name', async () => {
    const { id, result } = await run({ set: 'permit', split: 'sheet' });
    expect(result.files.map((f) => f.name)).toEqual(
      TEN_SHEETS.map((n) => `336 Golfview Rd buildingplans ${n} Rev 0.pdf`),
    );
    expect(result.files.map((f) => f.sheets)).toEqual(TEN_SHEETS.map((n) => [n]));
    expect(result.files.map((f) => f.path)).toEqual(TEN_SHEETS.map((n) => `${tA}/${pA}/${id}/${n}.pdf`));
    for (const f of result.files) {
      const pdf = await pdfAt(f.path);
      expect(pdf.numPages, f.name).toBe(1);
      expect((await pdf.getPage(1)).view, f.name).toEqual(ARCH_D);
    }
  }, 180000);

  it('with no choice the same profile gives one PDF per set, the version in its name', async () => {
    const { result } = await run({ set: 'permit' });
    expect(result.files.map((f) => [f.name, f.sheets])).toEqual([
      ['336 Golfview Rd buildingplans Rev 0.pdf', TEN_SHEETS],
    ]);
  }, 180000);
});
