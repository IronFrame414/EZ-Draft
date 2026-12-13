// EZD-1608 (S09 Decision 6 "The project price snapshot is taken when the item is first placed in the project";
// vault/build/assumptions/EZD-1608.md Settled "When the snapshot is taken": "When a save first links the item to the
// project (a placed object carries its catalogItemId): written in POST /api/projects/[id]/objects after the save, once
// per project and item"): a save placing a fixture linked to a catalog item snapshots the item's cost and sell; a later
// save after the item's cost changed keeps the first snapshot; a Demo object links nothing. Same sign-in and mocks as
// detail-placed-event.test.ts beside it. Expected values: the item's cost $200.00 and sell $270.00 as written here.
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

const sink = (level: string, id: string, baseSeq: number, catalogItemId: string, status: 'new' | 'demo' = 'new') => ({
  id,
  baseSeq,
  deleted: false,
  type: 'fixture',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: {
    geometry: { center: { x: 10, y: 50 }, axis: { x: 1, y: 0 } },
    status,
    level,
    attributes: { kind: 'sink', width: 33, depth: 22, catalogItemId },
  },
});

describe('EZD-1608 price snapshot through the save route', () => {
  let tenant = '';
  let project = '';
  // The project's first floor (a new project has one), the level the objects stand on.
  let level = '';
  let editor: Member;
  let cookies: Map<string, string>;
  let releaseLock: () => Promise<void>;

  const post = async (body: Record<string, unknown>) => {
    state.store = new Map(cookies);
    reportMock.mockClear();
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
    return { res, json: JSON.parse(await res.text()) as unknown };
  };
  const itemOf = async () => {
    const [row] = await harnessSql()<{ id: string }[]>`
      insert into public.catalog_item (tenant_id, category, subcategory, name, unit_cost, markup_pct, sell_price)
      values (${tenant}::uuid, 'plumbing_fixtures', 'sink', 'Undermount sink', 200, 35, 270)
      returning id`;
    return row!.id;
  };
  const snapshotsOf = (itemId: string) =>
    harnessSql()<{ unit_cost: string; sell_price: string }[]>`
      select unit_cost::text, sell_price::text from public.project_price_snapshot
      where project_id = ${project}::uuid and catalog_item_id = ${itemId}::uuid`;
  const seqOf = async (id: string) =>
    (
      await harnessSql()<{ updated_seq: number }[]>`
        select updated_seq from public.model_object where project_id = ${project}::uuid and object_id = ${id}::uuid`
    )[0]!.updated_seq;

  beforeAll(async () => {
    releaseLock = await holdErrorAlertLock();
    // EZD-2095: the shared job-queue lock, taken after the error-alert lock and released before it.
    releaseJobQueue = await holdJobQueueShared();
    tenant = await createTenant();
    [project] = await createProjects(tenant, 1);
    const [floor] = await harnessSql()<{ object_id: string }[]>`
      select object_id from public.model_object where project_id = ${project}::uuid and type = 'floor' limit 1`;
    level = floor!.object_id;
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

  it('placing a linked object snapshots the item once; a later price change does not move it', async () => {
    const item = await itemOf();
    const id = randomUUID();
    const placed = await post({ lockEpoch: 0, changes: [sink(level, id, 0, item)] });
    expect(placed.res.status).toBe(200);
    expect(await snapshotsOf(item)).toEqual([{ unit_cost: '200.00', sell_price: '270.00' }]);

    await harnessSql()`update public.catalog_item set unit_cost = 250, sell_price = 337.5 where id = ${item}::uuid`;
    const again = await post({ lockEpoch: 0, changes: [sink(level, id, await seqOf(id), item)] });
    expect(again.res.status).toBe(200);
    expect(await snapshotsOf(item)).toEqual([{ unit_cost: '200.00', sell_price: '270.00' }]);
    expect(reportMock).not.toHaveBeenCalled();
  }, 120000);

  it('a Demo object links nothing', async () => {
    const item = await itemOf();
    const saved = await post({ lockEpoch: 0, changes: [sink(level, randomUUID(), 0, item, 'demo')] });
    expect(saved.res.status).toBe(200);
    expect(await snapshotsOf(item)).toEqual([]);
  }, 120000);
});
