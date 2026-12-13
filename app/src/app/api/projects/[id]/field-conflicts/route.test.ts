// EZD-1414 (AC-EZD-1414-1; vault/build/assumptions/EZD-1414.md Settled "The list" and "How a conflict leaves the list":
// "Mark resolved" (Edit model, no lock) sets the pin resolved and resolves its review item). Members sign in as in the
// field measurements route tests. Expected values: a 12' (144") wall flagged at 143 3/4" (143.75) lists measured
// 143.75, drawing 144 and delta −1/4" (−0.25) at its pin; GET needs View projects (canResolve only with Edit model);
// POST needs Edit model; another company's member gets 404 from both; a second Mark resolved still answers 200.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createWallData, CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { seedFieldPack } from '../../../../../../e2e/fixtures/field-pack';
import { setPermissions } from '../../../../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
} from '../../../../../../test-harness/rls/fixtures';
import { createSessionClient, type SessionCookieJar } from '../../../../../server/auth/supabase-server';
import { holdJobQueueSharedForFile } from '../../../../../../test-harness/jobs/queue-lock';

// EZD-2095: this file makes job rows, so it holds the shared job-queue lock from before its first row to
// after its last cleanup (job-queue-lock-coverage.test.ts).
holdJobQueueSharedForFile();

const state = vi.hoisted(() => ({ store: new Map<string, string>() }));

vi.mock('next/headers', () => ({
  cookies: async () => ({
    getAll: () => [...state.store].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string, options: unknown) => {
      const maxAge = (options as { maxAge?: number } | undefined)?.maxAge;
      if (value === '' || maxAge === 0) state.store.delete(name);
      else state.store.set(name, value);
    },
  }),
  headers: async () => new Headers(),
}));

function jarOver(store: Map<string, string>): SessionCookieJar {
  return {
    getAll: () => [...store].map(([name, value]) => ({ name, value })),
    set: (name, value, options) => {
      if (value === '' || options?.maxAge === 0) store.delete(name);
      else store.set(name, value);
    },
    isHttps: () => false,
  };
}

async function cookiesFor(email: string): Promise<Map<string, string>> {
  const { data: link, error: linkError } = await adminDb().auth.admin.generateLink({ type: 'magiclink', email });
  if (linkError || !link.properties) throw new Error(`generateLink failed: ${linkError?.message}`);
  const store = new Map<string, string>();
  const { error } = await createSessionClient(jarOver(store)).auth.verifyOtp({
    token_hash: link.properties.hashed_token,
    type: 'magiclink',
  });
  if (error) throw new Error(`verifyOtp failed: ${error.message}`);
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  return store;
}

type Who = { cookies: Map<string, string>; membershipId: string; appUserId: string; email: string };

async function get(id: string, who: Who) {
  state.store = new Map(who.cookies);
  const route = await import('./route');
  const res = await route.GET(
    new Request(`http://localhost/api/projects/${id}/field-conflicts`, {
      headers: { 'x-ezdraft-membership': who.membershipId },
    }),
    { params: Promise.resolve({ id }) },
  );
  return { res, body: (await res.json()) as Record<string, unknown> };
}

async function post(id: string, pinId: string, who: Who) {
  state.store = new Map(who.cookies);
  const route = await import('./[pinId]/route');
  const res = await route.POST(
    new Request(`http://localhost/api/projects/${id}/field-conflicts/${pinId}`, {
      method: 'POST',
      headers: { 'x-ezdraft-membership': who.membershipId },
    }),
    { params: Promise.resolve({ id, pinId }) },
  );
  return { res, body: (await res.json()) as Record<string, unknown> };
}

describe('EZD-1414 field conflicts routes', () => {
  let tenant = '';
  let project = '';
  let wallId = '';
  let office: Who;
  let viewer: Who;
  let foreman: Who;
  let otherTenant: Who;

  const member = async (t: string, permissions: string[]): Promise<Who> => {
    const m = await createMember({ tenantId: t, scope: 'all' });
    await setPermissions(t, m.membershipId, permissions as never);
    return { cookies: await cookiesFor(m.email), membershipId: m.membershipId, appUserId: m.appUserId, email: m.email };
  };

  /** A conflict pin as the Flag conflict trigger writes it, with its open review item. */
  const conflict = async (measured: number): Promise<string> => {
    const [row] = await harnessSql()<{ id: string }[]>`
      insert into public.field_pin
        (tenant_id, project_id, xy, object_id, kind, measured, drawing, delta, created_by, created_at)
      values (${tenant}::uuid, ${project}::uuid, ${harnessSql().json({ x: 72, y: 0 })}, ${wallId}::uuid, 'conflict',
        ${measured}, 144, ${measured - 144}, ${foreman.appUserId}::uuid, now())
      returning id`;
    await harnessSql()`select private.add_review_item(${project}::uuid, 'field_conflict', ${row!.id})`;
    return row!.id;
  };

  const openItems = async () =>
    (
      await harnessSql()<{ n: number }[]>`
        select open_items_count as n from public.project where id = ${project}::uuid`
    )[0]!.n;

  beforeAll(async () => {
    tenant = await createTenant();
    [project] = (await createProjects(tenant, 1)) as [string];
    const level = crypto.randomUUID();
    await seedFieldPack(harnessSql(), { tenantId: tenant, projectId: project, rooms: [], floor: level });
    const wall = createWallData({ start: { x: 0, y: 0 }, end: { x: 144, y: 0 }, level });
    if (!wall.ok) throw new Error(wall.reason);
    wallId = crypto.randomUUID();
    await harnessSql()`
      insert into public.model_object (project_id, object_id, tenant_id, type, data, schema_version, updated_seq)
      values (${project}::uuid, ${level}::uuid, ${tenant}::uuid, 'floor',
          ${harnessSql().json({ name: 'Floor 1', order: 1 })}, ${CURRENT_SCHEMA_VERSION}, 1),
        (${project}::uuid, ${wallId}::uuid, ${tenant}::uuid, 'wall', ${harnessSql().json(wall.data as never)},
          ${CURRENT_SCHEMA_VERSION}, 1)`;
    office = await member(tenant, ['view_projects', 'edit_model']);
    viewer = await member(tenant, ['view_projects']);
    foreman = await member(tenant, ['view_projects', 'flag_conflict']);
    await harnessSql()`update public.app_user set name = 'Luis Ortega' where id = ${foreman.appUserId}::uuid`;
    const tB = await createTenant();
    otherTenant = await member(tB, ['view_projects', 'edit_model']);
  }, 180000);

  afterEach(() => {
    state.store = new Map();
    vi.resetModules();
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('GET answers the open conflicts to View projects, with canResolve only for Edit model', async () => {
    const id = await conflict(143.75);
    const a = await get(project, office);
    expect(a.res.status).toBe(200);
    expect(a.res.headers.get('cache-control')).toBe('no-store');
    expect(a.body.canResolve).toBe(true);
    const row = (a.body.conflicts as { id: string }[]).find((c) => c.id === id);
    expect(row).toMatchObject({
      objectId: wallId,
      object: { kind: 'wall' },
      measured: 143.75,
      drawing: 144,
      delta: -0.25,
      xy: { x: 72, y: 0 },
      flaggedBy: 'Luis Ortega',
      photoUrl: null,
    });

    const v = await get(project, viewer);
    expect(v.res.status).toBe(200);
    expect(v.body.canResolve).toBe(false);

    expect((await get(project, otherTenant)).res.status).toBe(404);
    expect((await get('not-a-uuid', office)).res.status).toBe(404);
  });

  it('POST Mark resolved: 403 without Edit model, 404 for another company, then 200 and off the list and the pill', async () => {
    const id = await conflict(143.5);
    const before = await openItems();
    expect((await post(project, id, viewer)).res.status).toBe(403);
    expect((await post(project, id, otherTenant)).res.status).toBe(404);
    expect((await post(project, 'not-a-uuid', office)).res.status).toBe(404);
    expect((await post(project, crypto.randomUUID(), office)).res.status).toBe(404);
    expect(await openItems()).toBe(before);

    const r = await post(project, id, office);
    expect(r.res.status).toBe(200);
    expect(r.body).toEqual({ status: 'resolved' });
    expect(await openItems()).toBe(before - 1);
    const listed = (await get(project, office)).body.conflicts as { id: string }[];
    expect(listed.map((c) => c.id)).not.toContain(id);

    const again = await post(project, id, office);
    expect(again.res.status).toBe(200);
    expect(await openItems()).toBe(before - 1);
  });
});
