// EZD-2036 (Q-0915 decisions 05; AC-EZD-2036-2, AC-EZD-2036-3; S20 Permissions "View: View projects"; 11 rule 9): the
// Project history read through public.list_project_history. Local database, real sign-in.
// - A member of another company, a member whose project scope leaves the project out, and a member without View
//   projects get not found (P0002) and no rows.
// - A member who can see the project gets its rows, newest first, and no rows of another project of the same company
//   or of another company that names the same project id.
// - A row is the project's when its object is the project or its details name the project (projectId); the row read
//   carries the time, actor name, action and object, never the IP address or the details.
// - Pages hold 50 rows; a 51st row says another page follows.
// - event_log keeps no direct read: a member's select still returns nothing.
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
import type { Database } from '../db/database.types';
import { createEmitter } from './emit';
import { createEventLogSink } from './event-log';
import { loadProjectHistory } from './project-history';

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
type Rpc = { data: Record<string, unknown>[] | null; error: { code: string } | null };
const history = async (s: Session, project: string, page = 1) =>
  (await s.serverDb.rpc('list_project_history', {
    p_project: project,
    p_page: page,
  })) as unknown as Rpc;

const VIEW = ['view_projects'] as const;

async function logRow(opts: {
  tenant: string;
  action: string;
  objectType: string;
  objectId: string;
  details?: Record<string, unknown>;
  actor?: string | null;
  actorName?: string | null;
  at: string;
  ip?: string | null;
}): Promise<string> {
  const [row] = await harnessSql()<{ id: string }[]>`
    insert into public.event_log (tenant_id, actor_app_user_id, actor_name, action, object_type, object_id, details, ip,
      at)
    values (${opts.tenant}::uuid, ${opts.actor ?? null}::uuid, ${opts.actorName ?? null}, ${opts.action},
      ${opts.objectType}, ${opts.objectId}::uuid, ${harnessSql().json((opts.details ?? {}) as never)},
      ${opts.ip ?? null}::inet, ${opts.at}::timestamptz)
    returning id`;
  return row!.id;
}

describe('EZD-2036 Project history read (database)', () => {
  let tenant = '';
  let tenantB = '';
  let project = '';
  let second = '';
  let projectB = '';
  let viewer: Session;
  let viewerUser = '';
  let listedIn: Session;
  let listedOut: Session;
  let noView: Session;
  let otherCompany: Session;

  beforeAll(async () => {
    tenant = await createTenant();
    [project, second] = (await createProjects(tenant, 2)) as [string, string];
    const v = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, v.membershipId, [...VIEW]);
    viewerUser = v.appUserId;
    await harnessSql()`update public.app_user set name = 'Dana Ortiz' where id = ${viewerUser}::uuid`;
    viewer = await signIn(v.email);

    const li = await createMember({ tenantId: tenant, scope: 'listed', listed: [project] });
    await setPermissions(tenant, li.membershipId, [...VIEW]);
    listedIn = await signIn(li.email);

    const lo = await createMember({ tenantId: tenant, scope: 'listed', listed: [second] });
    await setPermissions(tenant, lo.membershipId, [...VIEW]);
    listedOut = await signIn(lo.email);

    const nv = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, nv.membershipId, ['add_markup']);
    noView = await signIn(nv.email);

    tenantB = await createTenant();
    [projectB] = (await createProjects(tenantB, 1)) as [string];
    const b = await createMember({ tenantId: tenantB, scope: 'all' });
    await setPermissions(tenantB, b.membershipId, [...VIEW]);
    otherCompany = await signIn(b.email);

    // The project's rows: a system row on the project, a member row on the project, a share link row that names the
    // project in its details. The second project's row, a company row and another company's row naming this
    // project's id must never show.
    await logRow({
      tenant,
      action: 'cleanup.due',
      objectType: 'project',
      objectId: project,
      details: { count: 3 },
      at: '2026-11-01T10:00:00Z',
    });
    await logRow({
      tenant,
      action: 'plan_set.issued',
      objectType: 'project',
      objectId: project,
      details: { rev_no: 0 },
      actor: viewerUser,
      actorName: 'Dana Ortiz',
      ip: '203.0.113.7',
      at: '2026-11-02T10:00:00Z',
    });
    await logRow({
      tenant,
      action: 'share_link.viewed',
      objectType: 'sent_package',
      objectId: randomUUID(),
      details: { projectId: project },
      at: '2026-11-03T10:00:00Z',
    });
    await logRow({
      tenant,
      action: 'project.renamed',
      objectType: 'project',
      objectId: second,
      details: { projectId: second },
      at: '2026-11-04T10:00:00Z',
    });
    await logRow({
      tenant,
      action: 'tenant.updated',
      objectType: 'tenant',
      objectId: tenant,
      at: '2026-11-04T11:00:00Z',
    });
    await logRow({
      tenant: tenantB,
      action: 'customer.created',
      objectType: 'project',
      objectId: project,
      details: { projectId: project },
      at: '2026-11-05T10:00:00Z',
    });
    await logRow({
      tenant: tenantB,
      action: 'project.created',
      objectType: 'project',
      objectId: projectB,
      at: '2026-11-05T11:00:00Z',
    });
  }, 180000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('AC-EZD-2036-3 a member who can see the project gets its rows, newest first, and no other project rows', async () => {
    const r = await history(viewer, project);
    expect(r.error).toBeNull();
    const rows = r.data ?? [];
    expect(rows.map((x) => x.action)).toEqual([
      'share_link.viewed',
      'plan_set.issued',
      'cleanup.due',
    ]);
    expect(rows[1]).toMatchObject({
      actor_name: 'Dana Ortiz',
      object_type: 'project',
      object_id: project,
    });
    expect(rows[2]!.actor_name).toBeNull();
    // Never the IP address or the details.
    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual([
        'action',
        'actor_name',
        'at',
        'id',
        'object_id',
        'object_type',
      ]);
    }
    const listed = await history(listedIn, project);
    expect(listed.error).toBeNull();
    expect((listed.data ?? []).map((x) => x.action)).toEqual(rows.map((x) => x.action));
  });

  it('AC-EZD-2036-3 another company, a member whose scope leaves the project out, and no View projects: not found', async () => {
    for (const s of [otherCompany, listedOut, noView]) {
      const r = await history(s, project);
      expect(r.error?.code).toBe('P0002');
      expect(r.data ?? []).toEqual([]);
    }
    // The other company's member reads its own project and never this company's rows.
    const own = await history(otherCompany, projectB);
    expect((own.data ?? []).map((x) => x.action)).toEqual(['project.created']);
    // A project id that is no project.
    expect((await history(viewer, randomUUID())).error?.code).toBe('P0002');
  });

  it('AC-EZD-2036-2 event_log keeps no direct read', async () => {
    const read = await viewer.serverDb.from('event_log').select('*');
    expect(read.error).toBeNull();
    expect(read.data).toEqual([]);
  });

  it('AC-EZD-2036-2 loadProjectHistory answers not found for a refusal', async () => {
    expect(await loadProjectHistory(db(listedOut), project, 1)).toEqual({
      ok: false,
      reason: 'not_found',
    });
    const ok = await loadProjectHistory(db(viewer), project, 1);
    expect(ok.ok && ok.rows.map((x) => x.action)).toEqual([
      'share_link.viewed',
      'plan_set.issued',
      'cleanup.due',
    ]);
    expect(ok.ok && ok.hasOlder).toBe(false);
  });

  it('AC-EZD-2036-1 pages hold 50 rows, newest first; a 51st row says another page follows', async () => {
    const [paged] = (await createProjects(tenant, 1)) as [string];
    const base = Date.parse('2026-10-01T00:00:00Z');
    for (let i = 0; i < 52; i += 1) {
      await logRow({
        tenant,
        action: 'lock.acquired',
        objectType: 'project',
        objectId: paged,
        at: new Date(base + i * 60_000).toISOString(),
      });
    }
    const one = await history(viewer, paged, 1);
    expect(one.data).toHaveLength(51);
    const first = await loadProjectHistory(db(viewer), paged, 1);
    const second = await loadProjectHistory(db(viewer), paged, 2);
    expect(first.ok && first.rows).toHaveLength(50);
    expect(first.ok && first.hasOlder).toBe(true);
    expect(second.ok && second.rows).toHaveLength(2);
    expect(second.ok && second.hasOlder).toBe(false);
    if (!first.ok || !second.ok) return;
    const times = [...first.rows, ...second.rows].map((r) => Date.parse(r.at));
    expect(times[0]).toBe(base + 51 * 60_000);
    expect(times[51]).toBe(base);
    for (let i = 1; i < times.length; i += 1) expect(times[i]!).toBeLessThan(times[i - 1]!);
  });

  it('rows written by the app are tied to their project: a definer writer and the default sink', async () => {
    const [own] = (await createProjects(tenant, 1)) as [string];
    // A transactional writer: rename_project logs project.renamed on the project. The viewer lacks the rename right,
    // so the row is written here as the function would, through the owner-only writer.
    await harnessSql()`
      select private.write_event_log_as('project.renamed', ${tenant}::uuid, ${viewerUser}::uuid, 'project',
        ${own}::uuid, jsonb_build_object('projectId', ${own}::uuid, 'from', 'A', 'to', 'B'), null)`;
    // The default sink, under the member's session: an event on a wall of the project.
    const wall = randomUUID();
    const { emit } = createEmitter({
      sinks: [createEventLogSink({ client: () => db(viewer), requestIp: async () => null })],
    });
    await emit(
      'wall.engineer_required',
      { wallId: wall, noteId: randomUUID(), fileId: null },
      { tenantId: tenant, projectId: own, actorId: viewerUser },
    );
    // A malformed projectId in details does not break a write and ties the row to no project.
    await harnessSql()`
      select private.write_event_log_as('share_link.viewed', ${tenant}::uuid, null, 'sent_package',
        ${randomUUID()}::uuid, jsonb_build_object('projectId', 'not-a-uuid'), null)`;

    const r = await history(viewer, own);
    expect(r.error).toBeNull();
    expect((r.data ?? []).map((x) => [x.action, x.object_type])).toEqual([
      ['wall.engineer_required', 'model_object'],
      ['project.renamed', 'project'],
    ]);
  });
});
