// EZD-620 (CLAUDE.md rule 4; 20261130160000_project_code_fields.sql header): project.code_fields and
// update_project_code_fields. One company cannot read or change another company's code fields; Edit model may set
// and clear them (Settled row 5), Create projects alone or a view-only member may not; unknown keys and values of the wrong json type are
// refused; the save reports the changed keys. Calls go through the gated serverDb of `signIn`, as the routes do.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRuleRegistry, type CodeRule } from '@ezdraft/geometry';
import { setPermissions } from '../../../test-harness/permissions/grant';
import { checkProject } from '../code-check/check-run';
import { loadProjectSettings } from '../projects/project-settings';
import { createProject, parseNewProject } from '../projects/projects';
import type { PermissionContext } from '../permissions';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';

type Answer = { status: string; tenant_id?: string; changed?: string[] };

describe('EZD-620 project code fields', () => {
  let tenantA = '';
  let editor: Session; // edit_model
  let creator: Session; // create_projects only
  let viewer: Session; // view_projects only
  let ownerB: Session; // another company, every permission used here
  let projectA = '';
  let viewerId = '';
  let viewerMembership = '';
  let projectB = '';

  const call = (s: Session, project: string, changes: unknown) =>
    s.serverDb.rpc('update_project_code_fields', { p_project: project, p_changes: changes as never });
  const stored = async (id: string) =>
    (await harnessSql()`select code_fields from public.project where id = ${id}::uuid`)[0]
      .code_fields as Record<string, unknown>;
  const create = async (s: Session) => {
    const r = await s.serverDb.rpc('create_project', {
      p_name: 'Code fields',
      p_address: '1 Test St',
      p_type: 'kitchen',
      p_customer_id: null as never,
      p_scope_of_work: null as never,
    });
    expect(r.error).toBeNull();
    return (r.data as { project_id: string }[])[0].project_id;
  };

  beforeAll(async () => {
    tenantA = await createTenant();
    const tenantB = await createTenant();
    const m1 = await createMember({ tenantId: tenantA, scope: 'all' });
    await setPermissions(tenantA, m1.membershipId, [
      'view_projects',
      'edit_model',
      'create_projects',
      'run_code_check',
    ]);
    const m2 = await createMember({ tenantId: tenantA, scope: 'all' });
    await setPermissions(tenantA, m2.membershipId, ['view_projects', 'create_projects']);
    const m3 = await createMember({ tenantId: tenantA, scope: 'all' });
    await setPermissions(tenantA, m3.membershipId, ['view_projects']);
    const m4 = await createMember({ tenantId: tenantB, scope: 'all' });
    await setPermissions(tenantB, m4.membershipId, ['view_projects', 'edit_model', 'create_projects']);
    editor = await signIn(m1.email);
    creator = await signIn(m2.email);
    viewer = await signIn(m3.email);
    viewerId = m3.appUserId;
    viewerMembership = m3.membershipId;
    ownerB = await signIn(m4.email);
    projectA = await create(editor);
    projectB = await create(ownerB);
  }, 120000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('a new project has no code fields', async () => {
    expect(await stored(projectA)).toEqual({});
  });

  it('Edit model sets values, reports the changed keys, and null clears one', async () => {
    const r = await call(editor, projectA, { county: 'Palm Beach', year_built: 1972, wind_borne_debris: true });
    expect(r.error).toBeNull();
    const a = r.data as Answer;
    expect(a.status).toBe('saved');
    expect(a.tenant_id).toBe(tenantA);
    expect(a.changed).toEqual(['county', 'wind_borne_debris', 'year_built']);
    expect(await stored(projectA)).toEqual({ county: 'Palm Beach', year_built: 1972, wind_borne_debris: true });

    const cleared = await call(editor, projectA, { year_built: null, county: 'Palm Beach' });
    expect((cleared.data as Answer).changed).toEqual(['year_built']);
    expect(await stored(projectA)).toEqual({ county: 'Palm Beach', wind_borne_debris: true });
  });

  it('Create projects alone may not set them, nor may a view-only member', async () => {
    expect((await call(editor, projectA, { flood_zone: 'ae' })).error).toBeNull();
    const c = await call(creator, projectA, { flood_zone: 'x' });
    expect(c.error?.code).toBe('42501');
    const v = await call(viewer, projectA, { flood_zone: 'x' });
    expect(v.error?.code).toBe('42501');
    expect((await stored(projectA)).flood_zone).toBe('ae');
  });

  it('refuses an unknown key, a value of the wrong type, a blank text and a non-object', async () => {
    for (const bad of [{ bogus: 1 }, { county: 3 }, { year_built: '1972' }, { wind_borne_debris: 'yes' }, { county: ' ' }, [1]]) {
      const r = await call(editor, projectA, bad);
      expect(r.error?.code, JSON.stringify(bad)).toBe('22023');
    }
  });

  it("another company's member can neither change nor read company A's code fields", async () => {
    const before = await stored(projectA);
    const r = await call(ownerB, projectA, { county: 'Broward' });
    expect(r.error?.code).toBe('P0002');
    expect(await stored(projectA)).toEqual(before);
    const read = await ownerB.serverDb.from('project').select('id, code_fields').eq('id', projectA);
    expect(read.data ?? []).toEqual([]);
    // Their own project is theirs to set; company A's members cannot reach it either.
    expect((await call(ownerB, projectB, { county: 'Broward' })).error).toBeNull();
    expect((await call(editor, projectB, { county: 'Duval' })).error?.code).toBe('P0002');
    expect(await stored(projectB)).toEqual({ county: 'Broward' });
    const readB = await editor.serverDb.from('project').select('id, code_fields').eq('id', projectB);
    expect(readB.data ?? []).toEqual([]);
  });

  it('AC-1: the code check reads climate zone 1 and no HVHZ for a Palm Beach project, with the stored fields', async () => {
    await call(editor, projectA, { county: 'Palm Beach', renovation_cost: 85000 });
    const seen: Record<string, unknown>[] = [];
    const rule: CodeRule = {
      id: 'T-620',
      code: 'FBC-R',
      type: 'automatic',
      trigger: 'new_work',
      sections: {},
      url: null,
      appliesTo: ['room'],
      test: (_o, ctx) => {
        seen.push({ ...ctx.project });
        return { status: 'pass' };
      },
    };
    const registry = createRuleRegistry(
      ['fbc8_nec2020', 'fbc9_nec2023'].map((edition) => ({ code: 'FBC-R', edition, rules: [rule] })),
    );
    const room = {
      id: '00000000-0000-4000-8000-0000000062b1',
      type: 'room',
      data: {
        geometry: { boundary: [{ x: 0, y: 0 }, { x: 120, y: 0 }, { x: 120, y: 120 }, { x: 0, y: 120 }] },
        status: 'existing',
        level: '00000000-0000-4000-8000-0000000062a1',
        attributes: { name: 'Kitchen' },
        closureOverride: null,
      },
    };
    const r = await checkProject(editor.serverDb, {
      projectId: projectA,
      model: { objects: [room as never] },
      registry,
    });
    expect(r).not.toBeNull();
    expect(seen[0]).toMatchObject({
      county: 'Palm Beach',
      renovation_cost: 85000,
      climate_zone: 1,
      hvhz: false,
      alteration_level: 1,
    });
  });

  it('the renovation cost and assessed value are not read back to a member without the right to see them', async () => {
    await call(editor, projectA, { renovation_cost: 85000, assessed_value: 300000, year_built: 1972 });
    const ctx: PermissionContext = {
      appUserId: viewerId,
      membershipId: viewerMembership,
      scope: 'all',
      permissions: new Set(['view_projects']),
      listedProjectIds: new Set(),
    };
    const loaded = await loadProjectSettings(viewer.serverDb, ctx, projectA);
    expect(loaded?.settings.codeFields?.year_built).toBe(1972);
    expect(loaded?.settings.codeFields).not.toHaveProperty('renovation_cost');
    expect(loaded?.settings.codeFields).not.toHaveProperty('assessed_value');
    expect(loaded?.settings.can.codeFields).toBe(false);
    const priced = await loadProjectSettings(viewer.serverDb, {
      ...ctx,
      permissions: new Set(['view_projects', 'see_sell_prices']),
    }, projectA);
    expect(priced?.settings.codeFields?.renovation_cost).toBe(85000);
  });

  it('the wizard creates a project with its code fields (Create projects and Edit model); a field that does not fit is refused', async () => {
    const body = {
      name: 'Wizard',
      address: '2 Test St',
      type: 'bath',
      customerId: null,
      scopeOfWork: '',
      codeFields: { county: 'Palm Beach', sewer_or_septic: 'septic', year_built: 1985 },
    };
    const v = parseNewProject(body);
    expect(v?.codeFields).toEqual(body.codeFields);
    const r = await createProject(editor.serverDb, v!);
    expect(r.ok).toBe(true);
    if (r.ok) expect(await stored(r.projectId)).toEqual(body.codeFields);
    expect(parseNewProject({ ...body, codeFields: { county: 'Cook' } })).toBeNull();
    expect(parseNewProject({ ...body, codeFields: { bogus: true } })).toBeNull();
  });
});
