// EZD-3155 (ticket state (4) "Cost line": "shown only to members with See company costs ... and worked out on the
// server"; state (3) "No AI key"; AC-EZD-3155-2, -4): GET the start of a layout read. The cost is the worked example of
// server/jobs/ai-purposes/sketch-read-start.ts: 2,000 input and 8,000 output tokens at $2 and $10 per million (09l) is
// $0.084. A member without See company costs gets no cost key at all. No live model is called.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../../server/permissions', () => ({
  can: vi.fn(),
  requireApiPermission: vi.fn(),
  requirePermission: vi.fn(() => null),
}));
vi.mock('../../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));

import { can, requireApiPermission } from '../../../../../../server/permissions';
import { GET } from './route';

const P = '11111111-1111-4111-8111-111111111111';

const call = (id = P) =>
  GET(new Request(`http://localhost/api/projects/${id}/imports/layout-read`), {
    params: Promise.resolve({ id }),
  });
const member = (costs: boolean) => {
  vi.mocked(requireApiPermission).mockResolvedValueOnce({ session: {}, ctx: {} } as never);
  vi.mocked(can).mockImplementation((_ctx, key) => key === 'see_company_costs' && costs);
};

describe('EZD-3155 the start of a layout read', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it('AC-EZD-3155-4: a member with See company costs gets the estimated cost', async () => {
    member(true);
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ aiKey: 'set', costUsd: 0.084 });
    expect(vi.mocked(can)).toHaveBeenCalledWith({}, 'see_company_costs', { projectId: P });
  });

  it('AC-EZD-3155-4: a member without it gets no cost in the answer', async () => {
    member(false);
    const res = await call();
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ aiKey: 'set' });
    expect(text).not.toMatch(/cost|0\.08/i);
  });

  it('AC-EZD-3155-2: with no AI key the answer says so', async () => {
    vi.stubEnv('AI_MODE', 'live');
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    member(false);
    expect(await (await call()).json()).toEqual({ aiKey: 'not_set' });
  });

  it('a project id that is not a uuid is not found', async () => {
    member(true);
    expect((await call('nope')).status).toBe(404);
  });
});
