// EZD-3155 (ticket state (3) "No AI key"; AC-EZD-3155-2): with no AI key for the read (AI_MODE live and an empty
// ANTHROPIC_API_KEY, so the AI client answers ai_key_not_set, server/ai/config.ts), a layout read is not started: 409
// ai_key_not_set with the no-key message, no job queued and no import.started sent. A plan image uploaded as an
// underlay only (no layoutIds) still starts as before, so the drawing stays under the plan for tracing by hand. No
// model is called: the check runs before any request (net guard, vitest.setup.ts). Mock pattern of layout-start.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
vi.mock('../../../../../server/jobs/enqueue', () => ({
  enqueueJob: vi.fn(async () => ({ id: 'j' })),
}));

import { emit } from '../../../../../server/events';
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
const permitted = () => {
  vi.mocked(requireApiPermission).mockResolvedValueOnce({ session: { appUserId: U }, ctx: {} } as never);
  vi.mocked(checkImportFiles).mockResolvedValueOnce({
    ok: true,
    tenantId: T,
    scanIds: [],
    meshIds: [],
    layoutIds: [IMG],
  });
};

describe('EZD-3155 no AI key: detection is not started', () => {
  beforeEach(() => {
    vi.stubEnv('AI_MODE', 'live');
    vi.stubEnv('ANTHROPIC_API_KEY', '');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it('AC-EZD-3155-2: a layout read with no AI key queues no job and answers the no-key message', async () => {
    permitted();
    const res = await call({ sourceFileIds: [IMG], layoutIds: [IMG] });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: { code: 'ai_key_not_set', message_key: 'error.layout_ai_key_not_set' },
    });
    expect(enqueueJob).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it('AC-EZD-3155-2: the same plan image as an underlay only still uploads, so it can be traced by hand', async () => {
    permitted();
    const res = await call({ sourceFileIds: [IMG] });
    expect(res.status).toBe(202);
    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it('with the key set, the layout read is queued as before', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-test-not-a-real-key');
    permitted();
    const res = await call({ sourceFileIds: [IMG], layoutIds: [IMG] });
    expect(res.status).toBe(202);
    expect(enqueueJob).toHaveBeenCalledTimes(1);
  });
});
