// EZD-2245 (2.5D build spec "Scale and paper": "Paper sizes: 11x17 by default, 24x36 as an option"; audit decision 4
// "Lift the forced 24x36 on permit sets" and Spec Q1 "Three sizes: 8 1/2 x 11 (letter), 11x17 (default), 24x36";
// AC-EZD-2245-2, AC-EZD-2245-3; CLAUDE.md rule 4). Local database, real sign-in, the gated serverDb: a submittal
// profile saves letter, 11x17 or 24x36 (migration 20270102130000_submittal_profile_sheet_sizes.sql), a new seeded
// default is 11x17, a stored 24x36 profile keeps its size, row security is unchanged (another company can neither
// read nor change the size), and a project's sheet size (its sheet sets) does not follow its profile's size.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setPermissions } from '../../../test-harness/permissions/grant';
import { describeTenantIsolation } from '../../../test-harness/rls/isolation';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { defaultSheetSetData } from '../../lib/sheets/sheet-set';
import { loadProjectSheetSets } from '../sheets/sheets';

describe('EZD-2245 submittal profile sheet size (database)', () => {
  let tenantA = '';
  let owner: Session; // settings_sheet_presets, projects, edit_model
  let ownerB: Session; // another company, settings_sheet_presets
  let defaultId = '';

  const sizeOf = async (id: string) =>
    (await harnessSql()<{ sheet_size: string }[]>`
      select sheet_size from public.submittal_profile where id = ${id}::uuid`)[0]?.sheet_size;
  const update = (s: Session, id: string, changes: Record<string, unknown>) =>
    s.serverDb.rpc('update_submittal_profile', { p_id: id, p_changes: changes as never });
  const createProject = async (name: string) => {
    const r = await owner.serverDb.rpc('create_project', {
      p_name: name,
      p_address: '336 Golfview Rd',
      p_type: 'kitchen',
      p_customer_id: null as never,
      p_scope_of_work: null as never,
    });
    if (r.error) throw new Error(r.error.message);
    return (r.data as { project_id: string }[])[0].project_id;
  };
  const saveSet = async (project: string, id: string, size: string) => {
    const lock = await owner.serverDb.rpc('acquire_edit_lock', { p_project: project, p_device_id: 'dev-2245' });
    if (lock.error) throw new Error(lock.error.message);
    const r = await owner.serverDb.rpc('save_objects', {
      p_project: project,
      p_lock_epoch: Number((lock.data as { lock_epoch: number }).lock_epoch),
      p_changes: [
        {
          id,
          base_seq: 0,
          deleted: false,
          type: 'sheet_set',
          schema_version: CURRENT_SCHEMA_VERSION,
          data: { ...defaultSheetSetData('permit'), size },
        },
      ],
    });
    if (r.error) throw new Error(r.error.message);
  };
  const setSizes = async (project: string) =>
    (await loadProjectSheetSets(owner.serverDb, project))?.map((x) => [x.kind, x.size]) ?? null;

  beforeAll(async () => {
    tenantA = await createTenant();
    const tenantB = await createTenant();
    await harnessSql()`select private.seed_submittal_profile(${tenantA}::uuid)`;
    await harnessSql()`select private.seed_submittal_profile(${tenantB}::uuid)`;
    defaultId = (
      await harnessSql()<{ id: string }[]>`
        select id from public.submittal_profile where tenant_id = ${tenantA}::uuid and is_default`
    )[0].id;
    const m1 = await createMember({ tenantId: tenantA, scope: 'all' });
    await setPermissions(tenantA, m1.membershipId, [
      'view_projects',
      'create_projects',
      'edit_model',
      'settings_sheet_presets',
    ]);
    const m2 = await createMember({ tenantId: tenantB, scope: 'all' });
    await setPermissions(tenantB, m2.membershipId, ['view_projects', 'settings_sheet_presets']);
    owner = await signIn(m1.email);
    ownerB = await signIn(m2.email);
  }, 180000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  // Row security is unchanged by the migration: one company cannot read or change another company's profiles.
  describeTenantIsolation('submittal_profile', {
    makeRow: (t) => ({ tenant_id: t, department: `Iso ${randomUUID()}`, is_default: false, sheet_size: '8.5x11' }),
  });

  it('a newly seeded company default is 11x17 (the table default)', async () => {
    expect(await sizeOf(defaultId)).toBe('11x17');
  });

  it('AC-EZD-2245-2: a profile saves letter, 24x36 and 11x17; any other size is refused', async () => {
    for (const size of ['8.5x11', '24x36', '11x17']) {
      const r = await update(owner, defaultId, { sheet_size: size });
      expect(r.error).toBeNull();
      expect((r.data as { changed: string[] }).changed).toEqual(['sheet_size']);
      expect(await sizeOf(defaultId)).toBe(size);
    }
    for (const bad of ['letter', '36x48', '', null]) {
      expect((await update(owner, defaultId, { sheet_size: bad })).error?.code).toBe('22023');
    }
    expect(await sizeOf(defaultId)).toBe('11x17');
  });

  it('AC-EZD-2245-2: a stored 24x36 profile keeps 24x36, and New profile copies the size of its source', async () => {
    expect((await update(owner, defaultId, { sheet_size: '24x36' })).error).toBeNull();
    const made = await owner.serverDb.rpc('create_submittal_profile', { p_department: 'City of Boca Raton' });
    expect(made.error).toBeNull();
    const boca = (made.data as { id: string; sheet_size: string }[])[0];
    expect(boca.sheet_size).toBe('24x36');
    expect(await sizeOf(defaultId)).toBe('24x36');
  });

  it("AC-EZD-2245-2: another company's member can neither read nor change the size", async () => {
    const read = await ownerB.serverDb.from('submittal_profile').select('id').eq('id', defaultId);
    expect(read.error).toBeNull();
    expect(read.data).toEqual([]);
    expect((await update(ownerB, defaultId, { sheet_size: '8.5x11' })).error?.code).toBe('P0002');
    const direct = await ownerB.serverDb
      .from('submittal_profile')
      .update({ sheet_size: '8.5x11' })
      .eq('id', defaultId)
      .select('id');
    expect(direct.data ?? []).toEqual([]);
    expect(await sizeOf(defaultId)).toBe('24x36');
  });

  it("AC-EZD-2245-3: a project's sheet size does not follow its profile's size", async () => {
    const fresh = await createProject('Profile letter, set untouched');
    const stored = await createProject('Profile letter, stored 24x36 set');
    const setId = randomUUID();
    await saveSet(stored, setId, '24x36');
    expect(await setSizes(fresh)).toEqual([
      ['permit', '11x17'],
      ['client', '11x17'],
    ]);

    const letter = await owner.serverDb.rpc('create_submittal_profile', { p_department: 'Letter department' });
    expect(letter.error).toBeNull();
    const letterId = (letter.data as { id: string }[])[0].id;
    expect((await update(owner, letterId, { sheet_size: '8.5x11' })).error).toBeNull();
    for (const p of [fresh, stored]) {
      const r = await owner.serverDb.rpc('set_project_submittal_profile', { p_project: p, p_profile: letterId });
      expect(r.error).toBeNull();
    }
    expect((await update(owner, defaultId, { sheet_size: '8.5x11' })).error).toBeNull();

    expect(await setSizes(fresh)).toEqual([
      ['permit', '11x17'],
      ['client', '11x17'],
    ]);
    expect(await setSizes(stored)).toEqual([
      ['permit', '24x36'],
      ['client', '11x17'],
    ]);
    const [row] = await harnessSql()<{ size: string }[]>`
      select data ->> 'size' as size from public.model_object
      where project_id = ${stored}::uuid and object_id = ${setId}::uuid`;
    expect(row?.size).toBe('24x36');
  });
});
