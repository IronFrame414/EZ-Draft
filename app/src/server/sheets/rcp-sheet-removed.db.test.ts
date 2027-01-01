// EZD-3090a (AC-EZD-3090a-1; spec "Out of scope": the reflected ceiling plan; audit decision 2; ticket record "a
// saved sheet set's RCP sheet, with its viewports and notes, is dropped when the set is opened"): a permit set saved
// with viewports on A-6, A6.0 (the old number) and A-6.1, A-6 and A-6.1 marked changed, beside viewports on A-2 and E-1,
// in a project that still stores the Reflected ceiling plan box ticked, opens through the set selector query with no
// A-6 sheet, no A-6 viewport and no A-6 changed-viewport mark; A-2's and E-1's viewports keep their ids and order. No
// new table or policy: model_object's RLS covers the rows (sheet-sets.db.test.ts proves another company cannot read or
// change them); another company still reads nothing here.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { loadProjectSheetSets } from './sheets';

describe('EZD-3090a a saved set that holds the RCP sheet', () => {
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

  it('opens without A-6, A-6.1 and A6.0 and keeps every other sheet\'s viewports', async () => {
    const made = await editor.serverDb.rpc('create_project', {
      p_name: 'Saved RCP sheet',
      p_address: '1 Test St',
      p_type: 'kitchen',
      p_customer_id: null as never,
      p_scope_of_work: null as never,
    });
    expect(made.error).toBeNull();
    const project = (made.data as { project_id: string }[])[0]!.project_id;
    await harnessSql()`update public.project set scope_trades = array['rcp'] where id = ${project}::uuid`;
    const lock = await editor.serverDb.rpc('acquire_edit_lock', { p_project: project, p_device_id: 'dev-a' });
    expect(lock.error).toBeNull();

    const vp = (sheet: string) => ({ id: randomUUID(), sheet, kind: 'plan', level: null, view: 'proposed', scale: '1/4' });
    const viewports = [vp('A-2'), vp('A-6'), vp('E-1'), vp('A6.0'), vp('A-6.1')];
    const setId = randomUUID();
    const saved = await editor.serverDb.rpc('save_objects', {
      p_project: project,
      p_lock_epoch: Number((lock.data as { lock_epoch: number }).lock_epoch),
      p_changes: [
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
            viewportSheets: ['A-2', 'A-6', 'E-1', 'A-6.1'],
          },
        },
      ],
    });
    expect(saved.error).toBeNull();
    expect((saved.data as { status: string }).status).toBe('saved');

    const sets = await loadProjectSheetSets(editor.serverDb, project);
    const permit = sets?.[0];
    expect(permit?.id).toBe(setId);
    const numbers = permit?.sheets.map((s) => s.number) ?? [];
    expect(numbers.filter((n) => n.startsWith('A-6'))).toEqual([]);
    expect(permit?.viewports?.map((v) => [v.id, v.sheet])).toEqual([
      [viewports[0]!.id, 'A-2'],
      [viewports[2]!.id, 'E-1'],
    ]);
    expect(permit?.viewportSheets).toEqual(['A-2', 'E-1']);
    for (const v of permit?.viewports ?? []) expect(numbers).toContain(v.sheet);

    expect(await loadProjectSheetSets(other.serverDb, project)).toBeNull();
  });
});
