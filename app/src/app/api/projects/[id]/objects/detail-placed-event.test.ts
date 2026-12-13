// EZD-810 (S10 Events emitted "detail.placed (new): detail id, sheet number, callout locations"; vault/build/assumptions/
// EZD-810.md Settled "Creates the callout": "detail.placed carries detail id, sheet number and callout locations (event
// log only)"): a saved detail whose placement is new or moved sends detail.placed after detail.updated; a later save
// of the same placement sends none. Same sign-in and mocks as design-option-event.test.ts beside it.
// Expected callout: the 12" × 6" profile at 3" is 1 1/2" high on paper, so its bubble centre is 1/4" in from the
// block's left and 1 1/2 + 1/4 + 1/4 = 2" below its top: (0.5 + 0.25, 0.5 + 2) = (0.75, 2.5) on A5.0.
import { CURRENT_SCHEMA_VERSION, newDetailData, type DetailData } from '@ezdraft/geometry';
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
import {
  createSessionClient,
  type SessionCookieJar,
} from '../../../../../server/auth/supabase-server';
import { APP_BUILD_HEADER, appBuild } from '../../../../../lib/app-version';
import { emit } from '../../../../../server/events';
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
const emitMock = vi.mocked(emit);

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
  const { data: link, error: linkError } = await adminDb().auth.admin.generateLink({
    type: 'magiclink',
    email,
  });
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

const L = '00000000-0000-4000-8000-0000000000aa';
const S = '00000000-0000-4000-8000-0000000000bb';

const detailData = (placement: DetailData['placement']): DetailData => ({
  ...newDetailData({ number: 3, title: 'Floating shelf', scale: '3', start: 'blank', layerId: L, layerName: 'Layer 1' }),
  shapes: [{ id: S, kind: 'rectangle', role: 'cut', layer: L, a: { x: 0, y: 0 }, b: { x: 12, y: 6 } }],
  sheet: placement?.sheet ?? 'A5.0',
  placement,
});

const detailChange = (id: string, baseSeq: number, placement: DetailData['placement']) => ({
  id,
  baseSeq,
  deleted: false,
  type: 'detail',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: detailData(placement),
});

describe('EZD-810 detail.placed through the save route', () => {
  let tenant = '';
  let project = '';
  let editor: Member;
  let cookies: Map<string, string>;
  let releaseLock: () => Promise<void>;

  const post = async (body: Record<string, unknown>) => {
    state.store = new Map(cookies);
    emitMock.mockClear();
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
  const detailCalls = () => emitMock.mock.calls.filter((c) => c[0].startsWith('detail.'));
  const seqOf = async (id: string) =>
    (
      await harnessSql()<{ updated_seq: number }[]>`
        select updated_seq from public.model_object
        where project_id = ${project}::uuid and object_id = ${id}::uuid`
    )[0]!.updated_seq;

  beforeAll(async () => {
    releaseLock = await holdErrorAlertLock();
    // EZD-2095: the shared job-queue lock, taken after the error-alert lock and released before it.
    releaseJobQueue = await holdJobQueueShared();
    tenant = await createTenant();
    [project] = await createProjects(tenant, 1);
    editor = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, editor.membershipId, ['view_projects', 'edit_model']);
    cookies = await cookiesFor(editor.email);
  }, 180000);

  afterEach(() => {
    state.store = new Map();
    vi.resetModules();
    emitMock.mockClear();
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

  it('placing sends detail.placed with the sheet and the bubble; saving it again unmoved sends none', async () => {
    const D = randomUUID();
    const made = await post({ lockEpoch: 0, changes: [detailChange(D, 0, null)] });
    expect(made.res.status).toBe(200);
    expect(detailCalls().map((c) => c[0])).toEqual(['detail.created']);

    const placement = { sheet: 'A5.0', position: { x: 0.5, y: 0.5 } };
    const placed = await post({ lockEpoch: 0, changes: [detailChange(D, await seqOf(D), placement)] });
    expect(placed.res.status).toBe(200);
    expect(detailCalls().map((c) => [c[0], c[1]])).toEqual([
      ['detail.updated', { detailId: D, number: 3 }],
      [
        'detail.placed',
        { detailId: D, number: 3, sheet: 'A5.0', callouts: [{ sheet: 'A5.0', x: 0.75, y: 2.5 }] },
      ],
    ]);
    expect(detailCalls()[1]![2]).toMatchObject({ tenantId: tenant, projectId: project, actorId: editor.appUserId });

    // The same placement saved again (a title edit): no detail.placed.
    const again = await post({ lockEpoch: 0, changes: [detailChange(D, await seqOf(D), placement)] });
    expect(again.res.status).toBe(200);
    expect(detailCalls().map((c) => c[0])).toEqual(['detail.updated']);

    // Moved to A5.1: detail.placed again, on A5.1.
    const moved = await post({
      lockEpoch: 0,
      changes: [detailChange(D, await seqOf(D), { sheet: 'A5.1', position: { x: 0.5, y: 0.5 } })],
    });
    expect(moved.res.status).toBe(200);
    expect(detailCalls().map((c) => [c[0], (c[1] as { sheet?: string }).sheet])).toEqual([
      ['detail.updated', undefined],
      ['detail.placed', 'A5.1'],
    ]);
    expect(reportMock).not.toHaveBeenCalled();
  }, 120000);
});
