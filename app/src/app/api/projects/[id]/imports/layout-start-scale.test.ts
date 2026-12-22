// EZD-3154 (spec "Starting a model" item 2; AC-EZD-3154-3): Drawn to scale names the plan image in toScaleIds as well
// as layoutIds. It is offered only when the underlay has a scale: a plan image with no scale is 409 scale_not_set
// and nothing is queued. A toScaleIds entry not in layoutIds is 400. Mock pattern of layout-start.test.ts.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../server/permissions', () => ({
  requireApiPermission: vi.fn(),
  requirePermission: vi.fn(() => null),
}));
vi.mock('../../../../../server/auth/supabase-server', () => ({
  createSessionClient: () => ({}),
}));
vi.mock('../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../server/events', () => ({ emit: vi.fn(async () => ({})) }));
vi.mock('../../../../../server/imports/start-import', () => ({ checkImportFiles: vi.fn() }));
vi.mock('../../../../../server/imports/layout-scale', () => ({ allHaveScale: vi.fn() }));
vi.mock('../../../../../server/jobs/enqueue', () => ({
  enqueueJob: vi.fn(async () => ({ id: 'j' })),
}));

import { allHaveScale } from '../../../../../server/imports/layout-scale';
import { checkImportFiles } from '../../../../../server/imports/start-import';
import { enqueueJob } from '../../../../../server/jobs/enqueue';
import { requireApiPermission } from '../../../../../server/permissions';
import { POST } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const IMG = '22222222-2222-4222-8222-222222222222';
const T = '44444444-4444-4444-8444-444444444444';
const U = '55555555-5555-4555-8555-555555555555';

const call = (body: unknown) =>
  POST(
    new Request(`http://localhost/api/projects/${P}/imports`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: P }) },
  );
const permitted = (hasScale: boolean) => {
  vi.mocked(requireApiPermission).mockResolvedValueOnce({ session: { appUserId: U }, ctx: {} } as never);
  vi.mocked(checkImportFiles).mockResolvedValueOnce({
    ok: true,
    tenantId: T,
    scanIds: [],
    meshIds: [],
    layoutIds: [IMG],
  });
  vi.mocked(allHaveScale).mockResolvedValueOnce(hasScale);
};

describe('EZD-3154 Drawn to scale at the import start', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('a scaled plan image read as drawn to scale queues the import with toScaleIds', async () => {
    permitted(true);
    const res = await call({ sourceFileIds: [IMG], layoutIds: [IMG], toScaleIds: [IMG] });
    expect(res.status).toBe(202);
    expect(allHaveScale).toHaveBeenCalledWith({}, P, [IMG]);
    expect(enqueueJob).toHaveBeenCalledWith(
      {},
      { kind: 'import', projectId: P, payload: { sourceFileIds: [IMG], toScaleIds: [IMG] } },
    );
  });

  it('AC-EZD-3154-3: a plan image with no scale is 409 scale_not_set and nothing is queued', async () => {
    permitted(false);
    const res = await call({ sourceFileIds: [IMG], layoutIds: [IMG], toScaleIds: [IMG] });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: { code: 'scale_not_set', message_key: 'error.layout_scale_not_set' },
    });
    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it('a hand sketch carries no toScaleIds', async () => {
    permitted(true);
    const res = await call({ sourceFileIds: [IMG], layoutIds: [IMG] });
    expect(res.status).toBe(202);
    expect(enqueueJob).toHaveBeenCalledWith({}, { kind: 'import', projectId: P, payload: { sourceFileIds: [IMG] } });
  });

  it('a toScaleIds entry that is not read for a layout is 400', async () => {
    permitted(true);
    expect((await call({ sourceFileIds: [IMG], toScaleIds: [IMG] })).status).toBe(400);
    expect(enqueueJob).not.toHaveBeenCalled();
  });
});
