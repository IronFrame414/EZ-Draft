// EZD-1611c (03c takeoff; 13b R2; CLAUDE.md rule 4; vault/build/assumptions/EZD-1611c.md Settled "The takeoff table"):
// the takeoff table. One company cannot read or change another company's rows (the EZD-006 isolation harness and a
// direct check); members read only projects in their scope; members never write (the takeoff_snapshot job writes
// through save_takeoff_snapshot, which members cannot call); the browser client without the API gate reads nothing.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setPermissions } from '../../../test-harness/permissions/grant';
import { describeTenantIsolation } from '../../../test-harness/rls/isolation';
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
import { holdJobQueueSharedForFile } from '../../../test-harness/jobs/queue-lock';

// EZD-2095: this file makes job rows, so it holds the shared job-queue lock from before its first row to
// after its last cleanup (job-queue-lock-coverage.test.ts).
holdJobQueueSharedForFile();

// A checkpoint to hang a takeoff row on (not sent, so the send trigger queues nothing).
const addVersion = async (tenant: string, project: string) =>
  (
    await harnessSql()<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${project}::uuid, ${tenant}::uuid, '{"objects":[]}'::jsonb, 8)
      returning id`
  )[0]!.id;

const LINE = { trade: 'ceiling', item: 'act_tile', qty: 18 };

describe('EZD-1611c takeoff RLS', () => {
  describeTenantIsolation('takeoff', {
    makeRow: async (t, ctx) => ({
      tenant_id: t,
      project_id: ctx.projectIds[0],
      model_version_id: await addVersion(t, ctx.projectIds[0]!),
      lines: [LINE],
      schema_version: 8,
    }),
  });

  let tenantA = '';
  let tenantB = '';
  let projectA = '';
  let projectA2 = '';
  let projectB = '';
  let rowA = '';
  let rowA2 = '';
  let rowB = '';
  let allA: Session;
  let listedA: Session;
  let allB: Session;

  const addRow = async (tenant: string, project: string) => {
    const version = await addVersion(tenant, project);
    return (
      await harnessSql()<{ id: string }[]>`
        insert into public.takeoff (tenant_id, project_id, model_version_id, lines, schema_version)
        values (${tenant}::uuid, ${project}::uuid, ${version}::uuid, ${harnessSql().json([LINE])}, 8)
        returning id`
    )[0]!.id;
  };
  const ids = async (s: Session) => {
    const { data, error } = await s.serverDb.from('takeoff').select('id');
    expect(error).toBeNull();
    return (data as { id: string }[]).map((r) => r.id).sort();
  };

  beforeAll(async () => {
    tenantA = await createTenant();
    tenantB = await createTenant();
    [projectA, projectA2] = await createProjects(tenantA, 2);
    [projectB] = await createProjects(tenantB, 1);
    rowA = await addRow(tenantA, projectA!);
    rowA2 = await addRow(tenantA, projectA2!);
    rowB = await addRow(tenantB, projectB!);
    const all = await createMember({ tenantId: tenantA, scope: 'all' });
    await setPermissions(tenantA, all.membershipId, ['view_projects', 'edit_model']);
    const listed = await createMember({ tenantId: tenantA, scope: 'listed', listed: [projectA2!] });
    await setPermissions(tenantA, listed.membershipId, ['view_projects']);
    const other = await createMember({ tenantId: tenantB, scope: 'all' });
    await setPermissions(tenantB, other.membershipId, ['view_projects', 'edit_model']);
    [allA, listedA, allB] = await Promise.all([
      signIn(all.email),
      signIn(listed.email),
      signIn(other.email),
    ]);
  }, 180000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  }, 180000);

  it('a member reads only their own company rows, on projects in scope', async () => {
    expect(await ids(allA)).toEqual([rowA, rowA2].sort());
    expect(await ids(allB)).toEqual([rowB]);
    expect(await ids(listedA)).toEqual([rowA2]);
  });

  it("one company cannot change or delete another company's rows, nor add one to its project", async () => {
    const upd = await allA.serverDb
      .from('takeoff')
      .update({ lines: [] })
      .eq('id', rowB)
      .select('id');
    expect(upd.data ?? []).toEqual([]);
    const del = await allA.serverDb.from('takeoff').delete().eq('id', rowB).select('id');
    expect(del.data ?? []).toEqual([]);
    const ins = await allA.serverDb.from('takeoff').insert({
      tenant_id: tenantB,
      project_id: projectB,
      model_version_id: await addVersion(tenantB, projectB),
      lines: [],
      schema_version: 8,
    });
    expect(ins.error).not.toBeNull();
    const rows = await harnessSql()<{ n: number; lines: unknown }[]>`
      select (select count(*)::int from public.takeoff where tenant_id = ${tenantB}::uuid) as n, lines
      from public.takeoff where id = ${rowB}::uuid`;
    expect(rows).toEqual([{ n: 1, lines: [LINE] }]);
  });

  it('members never write, not even their own company rows, and cannot call the job write', async () => {
    const ins = await allA.serverDb.from('takeoff').insert({
      tenant_id: tenantA,
      project_id: projectA,
      model_version_id: await addVersion(tenantA, projectA),
      lines: [],
      schema_version: 8,
    });
    expect(ins.error).not.toBeNull();
    const upd = await allA.serverDb
      .from('takeoff')
      .update({ lines: [] })
      .eq('id', rowA)
      .select('id');
    expect(upd.data ?? []).toEqual([]);
    const rpc = await allA.serverDb.rpc('save_takeoff_snapshot', {
      p_tenant: tenantA,
      p_project: projectA,
      p_version: await addVersion(tenantA, projectA),
      p_lines: [],
      p_schema_version: 8,
    });
    expect(rpc.error).not.toBeNull();
  });

  it('the browser client without the API gate reads nothing', async () => {
    const { data } = await allA.browserDb.from('takeoff').select('id');
    expect(data ?? []).toEqual([]);
  });
});
