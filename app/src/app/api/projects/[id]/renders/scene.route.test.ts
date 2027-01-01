// EZD-3138 AC-EZD-3138-3 (ticket "The server checks scene.json against a schema before the job is queued"): the renders
// route's queue step with bundle: true reads each render's bundle/scene.json and checks it against the schema
// (lib/renders/scene-schema.ts) before any render is decided or queued. A missing camera, a non-positive size, an
// unknown field or a missing file refuses the step 400 render_scene_invalid and no job is queued; a model with no lights
// (an empty list) still queues.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../server/permissions', async (actual) => ({
  ...(await actual<typeof import('../../../../../server/permissions')>()),
  requireApiPermission: vi.fn(),
}));
const TENANT = '66666666-6666-4666-8666-666666666666';
vi.mock('../../../../../server/auth/supabase-server', () => ({
  createSessionClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          in: async (_c: string, ids: string[]) => ({
            data: ids.map((id) => ({ id, tenant_id: TENANT, tier: 'standard', design_option_id: null })),
            error: null,
          }),
        }),
      }),
    }),
  }),
}));
vi.mock('../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../server/events', () => ({ emit: vi.fn(async () => ({})) }));
// The stored scene.json of each render, by its path.
const stored = vi.hoisted(() => new Map<string, Uint8Array>());
vi.mock('../../../../../server/storage/objects', async (actual) => ({
  ...(await actual<typeof import('../../../../../server/storage/objects')>()),
  readObject: vi.fn(async (_c: unknown, t: { bucket: string; path: string }) =>
    t.bucket === 'renders' ? (stored.get(t.path) ?? null) : null,
  ),
}));
vi.mock('../../../../../server/renders/tier-estimate', () => ({ loadTierCards: vi.fn() }));
vi.mock('../../../../../server/renders/allowance', () => ({
  loadAllowanceLeft: vi.fn(async () => null),
}));
vi.mock('../../../../../server/renders/credits', async (actual) => ({
  ...(await actual<typeof import('../../../../../server/renders/credits')>()),
  loadRenderCredits: vi.fn(async () => ({ mode: 'none' })),
  quoteRenderCredits: vi.fn(async () => ({ mode: 'none' })),
  assignRenderCredits: vi.fn(async () => ({ ok: true, extraUsd: 0 })),
}));
vi.mock('../../../../../server/renders/renders', async (actual) => ({
  ...(await actual<typeof import('../../../../../server/renders/renders')>()),
  queueRender: vi.fn(async (_c: unknown, id: string) => ({ ok: true, renderId: id, jobId: `job-${id}` })),
  setRenderBundle: vi.fn(async (_c: unknown, id: string) => ({
    ok: true,
    renderId: id,
    gltf: 'g',
    materials: 'm',
    scene: 's',
  })),
}));

import type { PermissionKey } from '../../../../../lib/permissions/catalog';
import { requireApiPermission } from '../../../../../server/permissions';
import { assignRenderCredits } from '../../../../../server/renders/credits';
import { queueRender, setRenderBundle } from '../../../../../server/renders/renders';
import { POST } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const U = '33333333-3333-4333-8333-333333333333';
const R1 = '77777777-7777-4777-8777-777777777777';
const R2 = '88888888-8888-4888-8888-888888888888';
const guard = vi.mocked(requireApiPermission);
const scenePath = (renderId: string) => `${TENANT}/${P}/${renderId}/bundle/scene.json`;

function permitted(keys: PermissionKey[]) {
  return {
    session: { appUserId: U },
    ctx: { permissions: new Set(keys), scope: 'all', listedProjectIds: new Set() },
  } as never;
}

const post = (body: unknown) =>
  POST(
    new Request(`http://localhost/api/projects/${P}/renders`, { method: 'POST', body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: P }) },
  );

const VALID = {
  version: 1,
  lights: [
    {
      id: '99999999-9999-4999-8999-999999999999',
      type: 'wall_sconce',
      catalogItemId: null,
      position: [0.762, 1.6764, -2.4384],
    },
  ],
  camera: { position: [0.254, 1.524, -0.508], target: [2.54, 1.2192, -1.27], fov: 50 },
  output: { width: 1920, height: 1440, samples: 512 },
};
const bytes = (v: unknown) => new TextEncoder().encode(typeof v === 'string' ? v : JSON.stringify(v));
const queue = (renderIds: string[]) => post({ step: 'queue', renderIds, mask: false, bundle: true, quality: 'final' });

function expectNothingQueued() {
  expect(assignRenderCredits).not.toHaveBeenCalled();
  expect(setRenderBundle).not.toHaveBeenCalled();
  expect(queueRender).not.toHaveBeenCalled();
}

describe('EZD-3138 AC-EZD-3138-3 the server checks scene.json before the job is queued', () => {
  afterEach(() => {
    vi.clearAllMocks();
    stored.clear();
  });

  const noCamera = Object.fromEntries(Object.entries(VALID).filter(([k]) => k !== 'camera'));
  const refused: [string, Uint8Array | null][] = [
    ['a missing camera', bytes(noCamera)],
    ['a width of 0', bytes({ ...VALID, output: { width: 0, height: 1440 } })],
    ['a negative height', bytes({ ...VALID, output: { width: 1920, height: -1 } })],
    ['an unknown field at the top', bytes({ ...VALID, strength: 800 })],
    ['an unknown field on a light', bytes({ ...VALID, lights: [{ ...VALID.lights[0], watts: 60 }] })],
    ['an unknown field on the camera', bytes({ ...VALID, camera: { ...VALID.camera, up: [0, 1, 0] } })],
    ['a file that is not JSON', bytes('{"version":1,')],
    ['no file at all', null],
  ];
  for (const [what, file] of refused) {
    it(`${what} is refused 400 render_scene_invalid and no job is queued`, async () => {
      if (file !== null) stored.set(scenePath(R1), file);
      guard.mockResolvedValueOnce(permitted(['run_standard_renders']));
      const res = await queue([R1]);
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe('render_scene_invalid');
      expectNothingQueued();
    });
  }

  it('a model with no lights gives an empty list and still queues', async () => {
    stored.set(scenePath(R1), bytes({ ...VALID, lights: [] }));
    guard.mockResolvedValueOnce(permitted(['run_standard_renders']));
    const res = await queue([R1]);
    expect(res.status).toBe(202);
    expect(((await res.json()) as { renders: unknown[] }).renders).toEqual([{ id: R1, jobId: `job-${R1}` }]);
    expect(setRenderBundle).toHaveBeenCalledTimes(1);
    expect(queueRender).toHaveBeenCalledTimes(1);
  });

  it('one bad scene.json among the step\'s renders queues none of them', async () => {
    stored.set(scenePath(R1), bytes(VALID));
    stored.set(scenePath(R2), bytes({ ...VALID, output: { width: 1920, height: 0 } }));
    guard.mockResolvedValueOnce(permitted(['run_standard_renders']));
    const res = await queue([R1, R2]);
    expect(res.status).toBe(400);
    expectNothingQueued();
  });

  it("each render's own folder is read: the scene.json of another render does not count", async () => {
    stored.set(scenePath(R2), bytes(VALID));
    guard.mockResolvedValueOnce(permitted(['run_standard_renders']));
    expect((await queue([R1])).status).toBe(400);
    expectNothingQueued();
  });

  it('a step that is not a bundle render reads no scene.json', async () => {
    guard.mockResolvedValueOnce(permitted(['run_standard_renders']));
    const res = await post({ step: 'queue', renderIds: [R1], mask: false });
    expect(res.status).toBe(202);
    expect(setRenderBundle).not.toHaveBeenCalled();
    expect(queueRender).toHaveBeenCalledTimes(1);
  });
});

// EZD-3145 (spec "Image rules": "Preview (low samples, small size) and Final (full samples, 1920 wide or larger)";
// AC-EZD-3145-1, -3): the queue step takes the press's quality level, refuses a bundle render without one, and checks
// each scene.json's output against that level's width and samples (lib/renders/quality.ts) before anything is queued.
describe('EZD-3145 the queue step and the quality level', () => {
  afterEach(() => {
    vi.clearAllMocks();
    stored.clear();
  });
  const final = { ...VALID, output: { width: 1920, height: 1440, samples: 512 } };
  const preview = { ...VALID, output: { width: 960, height: 720, samples: 32 } };
  const queueAt = (quality: string | undefined) =>
    post({ step: 'queue', renderIds: [R1], mask: false, bundle: true, ...(quality === undefined ? {} : { quality }) });

  it('a bundle step without a quality is refused 400 render_quality_missing and nothing is queued', async () => {
    stored.set(scenePath(R1), bytes(final));
    guard.mockResolvedValueOnce(permitted(['run_standard_renders']));
    const res = await queueAt(undefined);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('render_quality_missing');
    expectNothingQueued();
  });

  it('a quality other than preview or final is refused 400', async () => {
    stored.set(scenePath(R1), bytes(final));
    guard.mockResolvedValueOnce(permitted(['run_standard_renders']));
    expect((await queueAt('photoreal')).status).toBe(400);
    expectNothingQueued();
  });

  it('a quality on a step that is not a bundle render is refused 400', async () => {
    guard.mockResolvedValueOnce(permitted(['run_standard_renders']));
    const res = await post({ step: 'queue', renderIds: [R1], mask: false, quality: 'final' });
    expect(res.status).toBe(400);
    expect(queueRender).not.toHaveBeenCalled();
  });

  it('Final queues a 1920 wide scene.json and records final on the render', async () => {
    stored.set(scenePath(R1), bytes(final));
    guard.mockResolvedValueOnce(permitted(['run_standard_renders']));
    expect((await queueAt('final')).status).toBe(202);
    expect(vi.mocked(setRenderBundle).mock.calls[0]?.[2]).toBe('final');
  });

  it('Preview queues its smaller, lower-sample scene.json and records preview', async () => {
    stored.set(scenePath(R1), bytes(preview));
    guard.mockResolvedValueOnce(permitted(['run_standard_renders']));
    expect((await queueAt('preview')).status).toBe(202);
    expect(vi.mocked(setRenderBundle).mock.calls[0]?.[2]).toBe('preview');
  });

  const mismatched: [string, string, unknown][] = [
    ['a Final step with a Preview scene.json', 'final', preview],
    ['a Preview step with a Final scene.json', 'preview', final],
    ['a Final step whose scene.json is under 1920 wide', 'final', { ...final, output: { ...final.output, width: 1919 } }],
    ['a Final step whose scene.json has no samples', 'final', { ...final, output: { width: 1920, height: 1440 } }],
    ['a Preview step with Final samples', 'preview', { ...preview, output: { ...preview.output, samples: 512 } }],
  ];
  for (const [what, quality, scene] of mismatched) {
    it(`${what} is refused 400 render_scene_invalid and nothing is queued`, async () => {
      stored.set(scenePath(R1), bytes(scene));
      guard.mockResolvedValueOnce(permitted(['run_standard_renders']));
      const res = await queueAt(quality);
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe('render_scene_invalid');
      expectNothingQueued();
    });
  }
});
