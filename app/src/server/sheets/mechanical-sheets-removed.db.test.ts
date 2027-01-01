// EZD-3091 (AC-EZD-3091-2; spec "Out of scope": mechanical sheets; ticket record "A saved sheet set's M sheets are
// dropped when the set is opened"): a permit set saved with viewports on M-1, M1.0 (the old number) and M-2, M-1 and
// M-2 marked changed, beside viewports on A-2 and E-1, in a project with an air handler and a duct run, opens through
// the set selector query with no M sheet, no M viewport and no M changed-viewport mark; A-2's and E-1's viewports keep
// their ids and order. No new table or policy: model_object's RLS covers the rows (sheet-sets.db.test.ts proves another
// company cannot read or change them); another company still reads nothing here.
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
import { FLOOR_ID, airHandler, duct } from '../../lib/sheets/trade-fixtures';
import { loadProjectSheetSets } from './sheets';

describe('EZD-3091 a saved set that holds M sheets', () => {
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

  it('opens without the M sheets and keeps every other sheet\'s viewports', async () => {
    const made = await editor.serverDb.rpc('create_project', {
      p_name: 'Saved M sheets',
      p_address: '1 Test St',
      p_type: 'kitchen',
      p_customer_id: null as never,
      p_scope_of_work: null as never,
    });
    expect(made.error).toBeNull();
    const project = (made.data as { project_id: string }[])[0]!.project_id;
    const [floor] = await harnessSql()<{ object_id: string }[]>`
      select object_id from public.model_object where project_id = ${project}::uuid and type = 'floor'`;
    const level = floor!.object_id;
    const lock = await editor.serverDb.rpc('acquire_edit_lock', { p_project: project, p_device_id: 'dev-a' });
    expect(lock.error).toBeNull();

    const vp = (sheet: string) => ({ id: randomUUID(), sheet, kind: 'plan', level: null, view: 'proposed', scale: '1/4' });
    const viewports = [vp('A-2'), vp('M-1'), vp('E-1'), vp('M1.0'), vp('M-2')];
    const setId = randomUUID();
    const mechanical = [airHandler(), duct()].map((o) => ({
      id: o.id,
      base_seq: 0,
      deleted: false,
      type: o.type,
      schema_version: o.schema_version,
      data: JSON.parse(JSON.stringify(o.data).replaceAll(FLOOR_ID, level)),
    }));
    const saved = await editor.serverDb.rpc('save_objects', {
      p_project: project,
      p_lock_epoch: Number((lock.data as { lock_epoch: number }).lock_epoch),
      p_changes: [
        ...mechanical,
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
            viewportSheets: ['A-2', 'M-1', 'E-1', 'M-2'],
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
    expect(numbers.filter((n) => n.startsWith('M'))).toEqual([]);
    expect(permit?.viewports?.map((v) => [v.id, v.sheet])).toEqual([
      [viewports[0]!.id, 'A-2'],
      [viewports[2]!.id, 'E-1'],
    ]);
    expect(permit?.viewportSheets).toEqual(['A-2', 'E-1']);
    for (const v of permit?.viewports ?? []) expect(numbers).toContain(v.sheet);

    expect(await loadProjectSheetSets(other.serverDb, project)).toBeNull();
  });
});
