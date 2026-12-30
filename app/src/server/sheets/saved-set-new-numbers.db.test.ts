// EZD-3075b (AC-EZD-3075b-1; spec "Sheets and export" changed by audit decision 2; ticket record "A-1 draws today's
// Existing view, A-2 today's Proposed view and D-1 today's Demo view"): a permit set saved before the renumbering
// (viewports and notes on A1.0, A2.0, A3.0, E2.0) and a detail placed on A5.1 open on the new numbers through the set
// selector query: the viewports on A-1, D-1, A-2 and E-2, the changed-viewport sheets on the same, and the details
// sheet A-4.1 in the set. No new table or policy: model_object's RLS covers the rows (sheet-sets.db.test.ts proves
// another company cannot read or change them); another company still reads nothing here.
import { CURRENT_SCHEMA_VERSION, newDetailData } from '@ezdraft/geometry';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { loadProjectSheetSets } from './sheets';

describe('EZD-3075b a set saved with the old numbers', () => {
  let editor: Session;
  let other: Session;

  beforeAll(async () => {
    const tenant = await createTenant();
    const tenantB = await createTenant();
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m.membershipId, ['view_projects', 'edit_model', 'create_projects']);
    const mb = await createMember({ tenantId: tenantB, scope: 'all' });
    await setPermissions(tenantB, mb.membershipId, ['view_projects', 'edit_model']);
    editor = await signIn(m.email);
    other = await signIn(mb.email);
  }, 120000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('opens with the new numbers and keeps its viewports on the matching sheets', async () => {
    const made = await editor.serverDb.rpc('create_project', {
      p_name: 'Old numbers',
      p_address: '1 Test St',
      p_type: 'kitchen',
      p_customer_id: null as never,
      p_scope_of_work: null as never,
    });
    expect(made.error).toBeNull();
    const project = (made.data as { project_id: string }[])[0]!.project_id;
    const lock = await editor.serverDb.rpc('acquire_edit_lock', { p_project: project, p_device_id: 'dev-a' });
    expect(lock.error).toBeNull();

    const floor2 = randomUUID();
    const vp = (sheet: string, view: string, level: string | null) => ({
      id: randomUUID(),
      sheet,
      kind: 'plan',
      level,
      view,
      scale: '1/4',
    });
    const viewports = [
      vp('A1.0', 'existing', null),
      vp('A2.0', 'demo', null),
      vp('A3.0', 'proposed', null),
      vp('E2.0', 'proposed', floor2),
    ];
    const setId = randomUUID();
    const detail = {
      ...newDetailData({
        number: 1,
        title: 'Curb',
        scale: '1-1/2',
        start: 'blank',
        layerId: randomUUID(),
        layerName: 'Detail',
      }),
      sheet: 'A5.0',
      placement: { sheet: 'A5.1', position: { x: 2, y: 2 } },
    };
    const saved = await editor.serverDb.rpc('save_objects', {
      p_project: project,
      p_lock_epoch: Number((lock.data as { lock_epoch: number }).lock_epoch),
      p_changes: [
        {
          id: floor2,
          base_seq: 0,
          deleted: false,
          type: 'floor',
          schema_version: CURRENT_SCHEMA_VERSION,
          data: { name: 'Second floor', order: 2 },
        },
        {
          id: setId,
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
            viewports,
            viewportSheets: ['A1.0', 'A2.0', 'A3.0', 'E2.0'],
          },
        },
        {
          id: randomUUID(),
          base_seq: 0,
          deleted: false,
          type: 'detail',
          schema_version: CURRENT_SCHEMA_VERSION,
          data: detail,
        },
      ],
    });
    expect(saved.error).toBeNull();
    expect((saved.data as { status: string }).status).toBe('saved');

    const sets = await loadProjectSheetSets(editor.serverDb, project);
    const permit = sets?.[0];
    expect(permit?.id).toBe(setId);
    expect(permit?.viewports?.map((v) => [v.id, v.sheet, v.view, v.level])).toEqual([
      [viewports[0]!.id, 'A-1', 'existing', null],
      [viewports[1]!.id, 'D-1', 'demo', null],
      [viewports[2]!.id, 'A-2', 'proposed', null],
      [viewports[3]!.id, 'E-2', 'proposed', floor2],
    ]);
    expect(permit?.viewportSheets).toEqual(['A-1', 'D-1', 'A-2', 'E-2']);
    // Every sheet a viewport is on is a sheet of the set; the detail placed on A5.1 brings A-4.1.
    const numbers = permit?.sheets.map((s) => s.number) ?? [];
    for (const v of permit?.viewports ?? []) expect(numbers).toContain(v.sheet);
    expect(numbers).toContain('A-4.1');
    expect(numbers.some((n) => /^[AERPM]\d\.\d$/.test(n))).toBe(false);

    expect(await loadProjectSheetSets(other.serverDb, project)).toBeNull();
  });
});
