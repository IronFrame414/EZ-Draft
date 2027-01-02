// EZD-3090b (AC-EZD-3090b-1; audit decision 2 "no reflected ceiling plan"): the Reflected ceiling plan scope box
// is gone, but a project saved with it ticked still stores 'rcp' in project.scope_trades. Expected (ticket record):
// such a project loads and saves without error and the value is ignored: Project settings reads only the other
// boxes, a save that leaves the boxes alone succeeds, and a save of the boxes stores the three-box set sent. Calls
// go through the gated serverDb of `signIn`, as the routes do. CLAUDE.md rule 4: no table or policy is added; the
// load and save of another company's project read as not there.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import type { PermissionContext } from '../permissions';
import { loadProjectSettings, parseProjectSettingsPatch, saveProjectSettings } from './project-settings';

describe('EZD-3090b a project that still stores rcp', () => {
  let project = '';
  let projectB = '';
  let editor: Session;
  let ctx: PermissionContext;

  const stored = async (id: string) =>
    (await harnessSql()`select name, scope_trades from public.project where id = ${id}::uuid`)[0] as {
      name: string;
      scope_trades: string[];
    };
  const patch = (body: unknown) => {
    const p = parseProjectSettingsPatch(body);
    if (!p.ok) throw new Error('patch refused');
    return p.patch;
  };

  beforeAll(async () => {
    const tenantA = await createTenant();
    const tenantB = await createTenant();
    [project] = (await createProjects(tenantA, 1)) as [string];
    [projectB] = (await createProjects(tenantB, 1)) as [string];
    const m = await createMember({ tenantId: tenantA, scope: 'all' });
    await setPermissions(tenantA, m.membershipId, ['view_projects', 'edit_model', 'create_projects']);
    editor = await signIn(m.email);
    ctx = {
      appUserId: m.appUserId,
      membershipId: m.membershipId,
      scope: 'all',
      permissions: new Set(['view_projects', 'edit_model', 'create_projects']),
      listedProjectIds: new Set(),
    };
    await harnessSql()`update public.project set scope_trades = '{electrical,rcp}' where id in (${project}::uuid, ${projectB}::uuid)`;
  }, 120000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('AC-EZD-3090b-1: Project settings loads it with only the other boxes ticked', async () => {
    const loaded = await loadProjectSettings(editor.serverDb, ctx, project);
    expect(loaded).not.toBeNull();
    expect(loaded?.settings.project.scopeTrades).toEqual(['electrical']);
  });

  it('AC-EZD-3090b-1: a save that leaves the boxes alone succeeds and keeps the stored value', async () => {
    const r = await saveProjectSettings(editor.serverDb, project, patch({ name: 'Renamed kitchen' }), {});
    expect(r).toMatchObject({ ok: true, changed: ['name'] });
    expect(await stored(project)).toEqual({ name: 'Renamed kitchen', scope_trades: ['electrical', 'rcp'] });
  });

  it('AC-EZD-3090b-1: a save of the boxes stores the set sent, without rcp', async () => {
    const r = await saveProjectSettings(editor.serverDb, project, patch({ scopeTrades: ['electrical', 'plumbing'] }), {});
    expect(r).toMatchObject({ ok: true, changed: ['scope_trades'] });
    expect((await stored(project)).scope_trades).toEqual(['electrical', 'plumbing']);
  });

  it("rule 4: another company's project is not loaded or changed", async () => {
    expect(await loadProjectSettings(editor.serverDb, ctx, projectB)).toBeNull();
    const r = await saveProjectSettings(editor.serverDb, projectB, patch({ scopeTrades: [] }), {});
    expect(r).toEqual({ ok: false, code: 'project_not_found' });
    expect((await stored(projectB)).scope_trades).toEqual(['electrical', 'rcp']);
  });
});
