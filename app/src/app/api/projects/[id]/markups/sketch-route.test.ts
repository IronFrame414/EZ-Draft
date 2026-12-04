// EZD-2037 (Q-0916; S03 Sketch; S11 Permissions "Add clouds, arrows, dims, text: Add markup, plus edit lock";
// AC-EZD-2037-1, AC-EZD-2037-3; vault/build/assumptions/EZD-2037.md): the markup routes for plan sketches. GET
// ?target=plan lists the project's sketches under View projects, with whether the viewer may add; POST kind sketch
// needs Add markup and sends the lock epoch (409 when the definer answers stale_lock_epoch); a shape outside the five
// sketch shapes, or a raw stroke over SKETCH_MAX_POINTS points, is 400 before any write. The database rules are proven
// in server/markup/plan-sketch.db.test.ts. Mock pattern of route.test.ts.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../server/permissions', () => ({
  requireApiPermission: vi.fn(),
  requirePermission: vi.fn(() => null),
  can: vi.fn(() => true),
}));
vi.mock('../../../../../server/auth/supabase-server', () => ({
  createSessionClient: () => ({ member: true }),
}));
vi.mock('../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../server/markup/markup', () => ({
  MARKUP_TEXT_MAX: 1000,
  addMarkup: vi.fn(),
  addPlanSketch: vi.fn(),
  listMarkups: vi.fn(),
  listPlanSketches: vi.fn(),
  deleteMarkup: vi.fn(),
  editMarkupComment: vi.fn(),
}));

import { can, requireApiPermission, requirePermission } from '../../../../../server/permissions';
import {
  addMarkup,
  addPlanSketch,
  listMarkups,
  listPlanSketches,
} from '../../../../../server/markup/markup';
import { SKETCH_MAX_POINTS } from '../../../../../server/markup/sketch-limits';
import { GET, POST } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const F = '44444444-4444-4444-8444-444444444444';
const M = '33333333-3333-4333-8333-333333333333';
const CTX = { appUserId: 'me-1' };

const signedIn = () =>
  vi.mocked(requireApiPermission).mockResolvedValueOnce({ session: {}, ctx: CTX } as never);
const post = (body: unknown) =>
  POST(
    new Request(`http://localhost/api/projects/${P}/markups`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: P }) },
  );
const get = (query: string) =>
  GET(new Request(`http://localhost/api/projects/${P}/markups?${query}`), {
    params: Promise.resolve({ id: P }),
  });

const RECT = {
  kind: 'rectangle',
  corners: [
    { x: 0, y: 0 },
    { x: 48, y: 0 },
    { x: 48, y: 36 },
    { x: 0, y: 36 },
  ],
};
const sketch = (shape: unknown, lockEpoch: number | null = 4) => ({
  kind: 'sketch',
  floorId: F,
  geometry: { shape },
  lockEpoch,
});

describe('EZD-2037 plan sketch routes', () => {
  afterEach(() => vi.clearAllMocks());

  it('AC-EZD-2037-1 a sketch posts with Add markup, its floor and the lock epoch: 201 with its id', async () => {
    signedIn();
    vi.mocked(addPlanSketch).mockResolvedValueOnce({ ok: true, id: M });
    const res = await post(sketch(RECT));
    expect(res.status).toBe(201);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ id: M });
    expect(requireApiPermission).toHaveBeenCalledWith('add_markup');
    expect(requirePermission).toHaveBeenCalledWith(CTX, 'add_markup', { projectId: P });
    expect(addPlanSketch).toHaveBeenCalledWith(
      { member: true },
      { projectId: P, floorId: F, geometry: { shape: RECT }, lockEpoch: 4 },
    );
    expect(addMarkup).not.toHaveBeenCalled();
  });

  it('AC-EZD-2037-1 every Sketch shape is accepted', async () => {
    const shapes = [
      { kind: 'line', from: { x: 0, y: 0 }, to: { x: 96, y: 24 } },
      { kind: 'arc', center: { x: 0, y: 0 }, radius: 12, start: 0, sweep: -1.5 },
      { kind: 'circle', center: { x: 100, y: 50 }, radius: 12 },
      RECT,
      {
        kind: 'raw',
        points: Array.from({ length: SKETCH_MAX_POINTS }, (_, i) => ({ x: i, y: -i })),
      },
    ];
    for (const shape of shapes) {
      signedIn();
      vi.mocked(addPlanSketch).mockResolvedValueOnce({ ok: true, id: M });
      expect((await post(sketch(shape))).status).toBe(201);
    }
  });

  it('EZD-2037 a shape outside the five, or a raw stroke over the cap, is 400 before any write', async () => {
    const bad = [
      sketch({ kind: 'blob' }),
      sketch({ ...RECT, corners: RECT.corners.slice(0, 3) }),
      sketch({
        kind: 'raw',
        points: Array.from({ length: SKETCH_MAX_POINTS + 1 }, (_, i) => ({ x: i, y: i })),
      }),
      sketch({ kind: 'raw', points: [{ x: 0, y: 0 }] }),
      { ...sketch(RECT), floorId: 'not-a-uuid' },
      { ...sketch(RECT), text: 'no text on a sketch' },
    ];
    for (const body of bad) {
      signedIn();
      expect((await post(body)).status).toBe(400);
    }
    expect(addPlanSketch).not.toHaveBeenCalled();
  });

  it('AC-EZD-2037-3 the lock elsewhere is 409; refusals are 403 and 404; without Add markup nothing is sent', async () => {
    signedIn();
    vi.mocked(addPlanSketch).mockResolvedValueOnce({ ok: false, code: 'stale_lock_epoch' });
    const stale = await post(sketch(RECT));
    expect(stale.status).toBe(409);
    expect((await stale.json()).error.code).toBe('stale_lock_epoch');

    signedIn();
    vi.mocked(addPlanSketch).mockResolvedValueOnce({ ok: false, code: 'permission_denied' });
    expect((await post(sketch(RECT))).status).toBe(403);

    signedIn();
    vi.mocked(addPlanSketch).mockResolvedValueOnce({ ok: false, code: 'not_found' });
    expect((await post(sketch(RECT))).status).toBe(404);

    // A member without Add markup is stopped at the gate.
    vi.mocked(requireApiPermission).mockResolvedValueOnce(
      Response.json({ error: { code: 'permission_denied' } }, { status: 403 }) as never,
    );
    expect((await post(sketch(RECT))).status).toBe(403);
    expect(addPlanSketch).toHaveBeenCalledTimes(3);
  });

  it('AC-EZD-2037-3 GET ?target=plan lists the sketches under View projects, with canAdd for the viewer', async () => {
    const row = {
      id: M,
      kind: 'sketch',
      geometry: { shape: RECT },
      text: null,
      number: null,
      authorId: 'me-1',
      authorName: 'Josh Bishop',
      createdAt: '2026-12-04T00:00:00Z',
      floorId: F,
    };
    signedIn();
    vi.mocked(listPlanSketches).mockResolvedValueOnce([row as never]);
    vi.mocked(can).mockReturnValueOnce(false);
    const res = await get('target=plan');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ markups: [row], canAdd: false, me: 'me-1' });
    expect(requireApiPermission).toHaveBeenCalledWith('view_projects');
    expect(can).toHaveBeenCalledWith(CTX, 'add_markup', { projectId: P });
    expect(listMarkups).not.toHaveBeenCalled();
  });
});
