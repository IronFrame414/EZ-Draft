// EZD-1115 (AC-EZD-1115-2 "a save with 50 renders in the project adds no work to the save call"; 07 model.saved "The
// server recomputes nothing ... A background job compares the changed object ids with each approved or client-ready
// render's visible_object_ids"; vault/build/assumptions/EZD-1115.md Settled "How the check runs with no work in the save
// call": "AC-2 compares the save route's queries with 0 and 50 renders"). The real save route on the local stack, signed
// in as in price-snapshot.test.ts beside it: the same save in a project with no render and in one with 50 approved
// renders that each show a saved object makes the same database requests, touches no render and queues no job.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { holdErrorAlertLock } from '../../../../../../test-harness/errors/alert-lock';
import { setPermissions } from '../../../../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  type Member,
} from '../../../../../../test-harness/rls/fixtures';
import { createSessionClient, type SessionCookieJar } from '../../../../../server/auth/supabase-server';
import { APP_BUILD_HEADER, appBuild } from '../../../../../lib/app-version';
import { reportError } from '../../../../../server/errors/report';
import { holdJobQueueShared } from '../../../../../../test-harness/jobs/queue-lock';

// EZD-2095: this file makes job rows, so it also holds the shared job-queue lock (job-queue-lock-coverage.test.ts).
let releaseJobQueue: (() => Promise<void>) | undefined;

vi.mock('../../../../../server/errors/report', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../../server/errors/report')>();
  return { ...actual, reportError: vi.fn(async () => {}) };
});
const reportMock = vi.mocked(reportError);

vi.mock('../../../../../server/events', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../../server/events')>();
  const inner = actual.createEmitter({ sinks: [] }).emit;
  return { ...actual, emit: vi.fn((...args: Parameters<typeof inner>) => inner(...args)) };
});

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

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

const fixture = (level: string, id: string, baseSeq: number, x: number) => ({
  id,
  baseSeq,
  deleted: false,
  type: 'fixture',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: {
    geometry: { center: { x, y: 50 }, axis: { x: 1, y: 0 } },
    status: 'new',
    level,
    attributes: { kind: 'sink', width: 33, depth: 22 },
  },
});

describe('EZD-1115 a save does no render work', () => {
  let tenant = '';
  let none = '';
  let fifty = '';
  let editor: Member;
  let cookies: Map<string, string>;
  let releaseLock: () => Promise<void>;
  const levelOf = new Map<string, string>();

  // The save through the route, with every request the route makes to the database recorded (method and path, ids
  // blanked, sorted: reads started together finish in any order).
  const post = async (project: string, body: Record<string, unknown>) => {
    state.store = new Map(cookies);
    reportMock.mockClear();
    const real = globalThis.fetch;
    const calls: string[] = [];
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      calls.push(`${method} ${decodeURIComponent(url.pathname + url.search).replace(UUID, '<id>')}`);
      return real(input, init);
    });
    try {
      const { POST } = await import('./route');
      const res = await POST(
        new Request(`http://localhost/api/projects/${project}/objects`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            [APP_BUILD_HEADER]: String(appBuild()),
            'x-ezdraft-membership': editor.membershipId,
          },
          body: JSON.stringify(body),
        }),
        { params: Promise.resolve({ id: project }) },
      );
      return { res, json: JSON.parse(await res.text()) as unknown, calls: calls.sort() };
    } finally {
      spy.mockRestore();
    }
  };

  const seqOf = async (project: string, id: string) =>
    (
      await harnessSql()<{ updated_seq: number }[]>`
        select updated_seq from public.model_object where project_id = ${project}::uuid and object_id = ${id}::uuid`
    )[0]!.updated_seq;

  const renderRows = (project: string) =>
    harnessSql()<{ id: string; status: string; model_changed: boolean; updated_at: Date }[]>`
      select id, status, model_changed, updated_at from public.render where project_id = ${project}::uuid order by id`;
  const jobCount = async (project: string) =>
    (
      await harnessSql()<{ n: number }[]>`select count(*)::int as n from public.job where project_id = ${project}::uuid`
    )[0]!.n;

  beforeAll(async () => {
    releaseLock = await holdErrorAlertLock();
    // EZD-2095: the shared job-queue lock, taken after the error-alert lock and released before it.
    releaseJobQueue = await holdJobQueueShared();
    tenant = await createTenant();
    [none, fifty] = await createProjects(tenant, 2);
    for (const p of [none, fifty]) {
      const [floor] = await harnessSql()<{ object_id: string }[]>`
        select object_id from public.model_object where project_id = ${p}::uuid and type = 'floor' limit 1`;
      levelOf.set(p, floor!.object_id);
    }
    editor = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, editor.membershipId, ['view_projects', 'edit_model']);
    cookies = await cookiesFor(editor.email);
  }, 180000);

  afterEach(() => {
    state.store = new Map();
    vi.resetModules();
  });

  afterAll(async () => {
    try {
      await cleanup();
      await closeHarness();
    } finally {
      await releaseJobQueue?.();
      await releaseLock();
    }
  }, 180000);

  it('AC-EZD-1115-2 a save with 50 renders in the project adds no work to the save call', async () => {
    const idNone = randomUUID();
    const idFifty = randomUUID();
    // Place one object in each project, then give the second project 50 approved renders that show it.
    for (const [p, id] of [
      [none, idNone],
      [fifty, idFifty],
    ] as const) {
      const placed = await post(p, { lockEpoch: 0, changes: [fixture(levelOf.get(p)!, id, 0, 10)] });
      expect(placed.res.status).toBe(200);
    }
    const [v] = await harnessSql()<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${fifty}::uuid, ${tenant}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
    for (let no = 1; no <= 50; no++) {
      const id = randomUUID();
      const dir = `${tenant}/${fifty}/${id}`;
      await harnessSql()`
        insert into public.render (id, tenant_id, project_id, model_version_id, tier, render_no, status, output_path,
          preview_path, thumb_path, visible_object_ids)
        values (${id}::uuid, ${tenant}::uuid, ${fifty}::uuid, ${v!.id}::uuid, 'photoreal', ${no}, 'approved',
          ${`${dir}/full.png`}, ${`${dir}/1600.jpg`}, ${`${dir}/400.jpg`}, ${[idFifty]}::uuid[])`;
    }
    expect(await renderRows(none)).toEqual([]);
    const rendersBefore = await renderRows(fifty);
    expect(rendersBefore).toHaveLength(50);
    const jobsBefore = await jobCount(fifty);

    // The same edit in each project.
    const a = await post(none, {
      lockEpoch: 0,
      changes: [fixture(levelOf.get(none)!, idNone, await seqOf(none, idNone), 20)],
    });
    const b = await post(fifty, {
      lockEpoch: 0,
      changes: [fixture(levelOf.get(fifty)!, idFifty, await seqOf(fifty, idFifty), 20)],
    });
    expect(a.res.status).toBe(200);
    expect(b.res.status).toBe(200);
    expect(b.calls.length).toBeGreaterThan(0);
    expect(b.calls).toEqual(a.calls);
    expect(b.calls.some((c) => c.includes('/rest/v1/render'))).toBe(false);
    expect(await renderRows(fifty)).toEqual(rendersBefore);
    expect(await jobCount(fifty)).toBe(jobsBefore);
    expect(reportMock).not.toHaveBeenCalled();
  }, 120000);
});
