// EZD-1010 (S07 Controls "Option cost detail", "Duplicate option"; S07 Permissions "Create, duplicate, edit options ...:
// Edit model, plus the edit lock", "See option cost deltas: See company costs"; 13b R2; CLAUDE.md rule 4;
// vault/build/assumptions/EZD-1010.md Settled "Cost visibility and editing", "Duplicate option"): the member writes of
// design_option_cost_line through set_design_option_cost_lines and copy_design_option_cost_lines
// (20261207120000_design_option_cost_lines.sql). One company cannot read, set or copy another company's lines; Edit
// model, See company costs (set only), the project scope and the edit lock are checked; the table still has no member
// write policy.
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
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
import type { Database } from './database.types';
import { copyCostLines, listCostLines, setCostLines } from '../design-options/cost-lines';

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

describe('EZD-1010 option cost line writes', () => {
  let tA = '';
  let tB = '';
  let pA = '';
  let pA2 = '';
  let pB = '';
  const optA = randomUUID();
  const optB = randomUUID();
  const optOther = randomUUID();
  const optDen = randomUUID();
  let editor: Session;
  let noCosts: Session;
  let noModel: Session;
  let listed: Session;
  let outsider: Session;
  let editorUser = '';
  let outsiderUser = '';
  let noCostsUser = '';

  const addOption = async (
    tenant: string,
    project: string,
    id: string,
    label: string,
    by: string,
    groupId = '70000000-0000-4000-8000-000000000001',
  ) => {
    await harnessSql()`
      insert into public.model_object (project_id, object_id, tenant_id, type, data, schema_version, updated_seq,
        updated_by, deleted)
      values (${project}::uuid, ${id}::uuid, ${tenant}::uuid, 'design_option',
        ${harnessSql().json({
          groupId,
          groupName: 'Family room · faux beams',
          label,
          name: `Option ${label}`,
          status: 'draft',
          modelDelta: [],
        })}, 7, 1, ${by}::uuid, false)`;
  };
  const holdLock = async (tenant: string, project: string, user: string, epoch: number) => {
    await harnessSql()`
      insert into public.edit_lock (project_id, tenant_id, holder_app_user_id, lock_epoch, since)
      values (${project}::uuid, ${tenant}::uuid, ${user}::uuid, ${epoch}, now())
      on conflict (project_id) do update set holder_app_user_id = excluded.holder_app_user_id,
        lock_epoch = excluded.lock_epoch, since = now()`;
  };
  const rows = (option: string) =>
    harnessSql()<{ tenant_id: string; item: string; qty: string; unit_cost: string; sort: number }[]>`
      select tenant_id::text, item, qty::text, unit_cost::text, sort from public.design_option_cost_line
      where option_id = ${option}::uuid order by sort`;

  // The settled worked example's lines.
  const LINES = [
    { item: '6x8 box beam', qty: 3, unitCost: 412.5 },
    { item: 'Stain', qty: 12.5, unitCost: 8.1 },
  ];

  beforeAll(async () => {
    tA = await createTenant();
    tB = await createTenant();
    [pA, pA2] = await createProjects(tA, 2);
    [pB] = await createProjects(tB, 1);
    const e = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, e.membershipId, ['view_projects', 'edit_model', 'see_company_costs']);
    editorUser = e.appUserId;
    const nc = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, nc.membershipId, ['view_projects', 'edit_model']);
    noCostsUser = nc.appUserId;
    const nm = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, nm.membershipId, ['view_projects', 'see_company_costs']);
    const ls = await createMember({ tenantId: tA, scope: 'listed', listed: [pA2] });
    await setPermissions(tA, ls.membershipId, ['view_projects', 'edit_model', 'see_company_costs']);
    const out = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tB, out.membershipId, ['view_projects', 'edit_model', 'see_company_costs']);
    outsiderUser = out.appUserId;
    [editor, noCosts, noModel, listed, outsider] = await Promise.all([
      signIn(e.email),
      signIn(nc.email),
      signIn(nm.email),
      signIn(ls.email),
      signIn(out.email),
    ]);
    await addOption(tA, pA, optA, 'A', editorUser);
    await addOption(tA, pA, optB, 'B', editorUser);
    await addOption(tB, pB, optOther, 'A', outsiderUser);
    await addOption(tA, pA, optDen, 'A', editorUser, '70000000-0000-4000-8000-000000000002');
    await holdLock(tA, pA, editorUser, 3);
    await holdLock(tB, pB, outsiderUser, 2);
  }, 180000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  }, 180000);

  it('Edit model, See company costs and the lock: the lines are replaced in order and read back', async () => {
    expect(await setCostLines(db(editor), { projectId: pA, optionId: optB, lines: LINES, lockEpoch: 3 })).toEqual({
      ok: true,
    });
    expect(await rows(optB)).toEqual([
      { tenant_id: tA, item: '6x8 box beam', qty: '3.000', unit_cost: '412.50', sort: 0 },
      { tenant_id: tA, item: 'Stain', qty: '12.500', unit_cost: '8.10', sort: 1 },
    ]);
    const read = await listCostLines(db(editor), pA);
    expect(read.map((l) => [l.optionId, l.item, l.qty, l.unitCost])).toEqual([
      [optB, '6x8 box beam', 3, 412.5],
      [optB, 'Stain', 12.5, 8.1],
    ]);
    // A second save replaces, not adds.
    await setCostLines(db(editor), { projectId: pA, optionId: optB, lines: LINES.slice(1), lockEpoch: 3 });
    expect((await rows(optB)).map((r) => r.item)).toEqual(['Stain']);
    await setCostLines(db(editor), { projectId: pA, optionId: optB, lines: LINES, lockEpoch: 3 });
  });

  it('refused without See company costs, without Edit model, out of scope, without the lock, or with bad lines', async () => {
    const input = { projectId: pA, optionId: optA, lines: LINES, lockEpoch: 3 };
    expect(await setCostLines(db(noCosts), input)).toEqual({ ok: false, code: 'permission_denied' });
    expect(await setCostLines(db(noModel), input)).toEqual({ ok: false, code: 'permission_denied' });
    expect(await setCostLines(db(listed), input)).toEqual({ ok: false, code: 'not_found' });
    expect(await setCostLines(db(editor), { ...input, lockEpoch: 2 })).toEqual({
      ok: false,
      code: 'stale_lock_epoch',
    });
    expect(await setCostLines(db(editor), { ...input, optionId: randomUUID() })).toEqual({
      ok: false,
      code: 'not_found',
    });
    for (const bad of [
      { item: ' ', qty: 1, unitCost: 1 },
      { item: 'x'.repeat(201), qty: 1, unitCost: 1 },
      { item: 'Beam', qty: 0, unitCost: 1 },
      // Rounds to 0 at the stored 3 decimals.
      { item: 'Beam', qty: 0.0004, unitCost: 1 },
      { item: 'Beam', qty: 1, unitCost: -1 },
    ])
      expect(await setCostLines(db(editor), { ...input, lines: [bad] })).toEqual({ ok: false, code: 'invalid_input' });
    expect(await rows(optA)).toEqual([]);
  });

  it("one company cannot read, set or copy another company's lines", async () => {
    // The other company's member, holding its own project's lock, names company A's project and options.
    expect(
      await setCostLines(db(outsider), { projectId: pA, optionId: optB, lines: LINES.slice(0, 1), lockEpoch: 3 }),
    ).toEqual({ ok: false, code: 'not_found' });
    expect(await copyCostLines(db(outsider), { projectId: pA, from: optB, to: randomUUID(), lockEpoch: 3 })).toEqual({
      ok: false,
      code: 'not_found',
    });
    // Its own project with company A's option id: not an option of that project.
    expect(
      await copyCostLines(db(outsider), { projectId: pB, from: optB, to: optOther, lockEpoch: 2 }),
    ).toEqual({ ok: false, code: 'not_found' });
    expect(await listCostLines(db(outsider), pA)).toEqual([]);
    expect((await rows(optB)).map((r) => r.item)).toEqual(['6x8 box beam', 'Stain']);
    expect(await rows(optOther)).toEqual([]);
  });

  it('Duplicate option copies the lines to the new option (Edit model and the lock; no See company costs needed)', async () => {
    // The member without See company costs takes the lock.
    await holdLock(tA, pA, noCostsUser, 4);
    const fresh = randomUUID();
    expect(await copyCostLines(db(noCosts), { projectId: pA, from: optB, to: fresh, lockEpoch: 4 })).toEqual({
      ok: true,
    });
    expect((await rows(fresh)).map((r) => [r.tenant_id, r.item, r.qty, r.unit_cost, r.sort])).toEqual([
      [tA, '6x8 box beam', '3.000', '412.50', 0],
      [tA, 'Stain', '12.500', '8.10', 1],
    ]);
    // A retried copy adds nothing.
    await copyCostLines(db(noCosts), { projectId: pA, from: optB, to: fresh, lockEpoch: 4 });
    expect(await rows(fresh)).toHaveLength(2);
    expect(await copyCostLines(db(noModel), { projectId: pA, from: optB, to: randomUUID(), lockEpoch: 4 })).toEqual({
      ok: false,
      code: 'permission_denied',
    });
    // A saved target that is not an option of the source's group is refused.
    expect(await copyCostLines(db(noCosts), { projectId: pA, from: optB, to: optDen, lockEpoch: 4 })).toEqual({
      ok: false,
      code: 'invalid_input',
    });
    expect(await rows(optDen)).toEqual([]);
    // The editor no longer holds the lock.
    expect(await copyCostLines(db(editor), { projectId: pA, from: optB, to: randomUUID(), lockEpoch: 4 })).toEqual({
      ok: false,
      code: 'stale_lock_epoch',
    });
  });

  it('members still cannot write the table directly', async () => {
    const ins = await editor.serverDb.from('design_option_cost_line').insert({
      tenant_id: tA,
      project_id: pA,
      option_id: optA,
      item: 'Direct',
      qty: 1,
      unit_cost: 1,
    });
    expect(ins.error).not.toBeNull();
    expect(await rows(optA)).toEqual([]);
  });
});
