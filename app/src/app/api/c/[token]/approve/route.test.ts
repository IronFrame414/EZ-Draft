// EZD-1211 (S18 Approve; vault/build/assumptions/EZD-1211.md Settled "Approve conditions", "Signature image", "IP and
// time zone"): POST /api/c/[token]/approve, with the approval itself stubbed (approve.db.test.ts runs it against the
// database). The body shape, the request IP handed on, and the status for each answer.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const approveSend = vi.fn();
const clientLinkAllows = vi.fn(async () => true);
const clientLinkKey = vi.fn((): string | null => null);
const kickJobRunner = vi.fn();

vi.mock('../../../../../server/sends/approve', () => ({ approveSend, SIGNATURE_MAX_BYTES: 1_000_000 }));
// EZD-2101: the route takes its slot from the client links' own count (it was the error tunnel's).
vi.mock('../../../../../server/errors/client-link-throttle', () => ({ clientLinkAllows, clientLinkKey }));
vi.mock('../../../../../server/errors/route-failure', () => ({ reportRouteFailure: vi.fn(async () => {}) }));
vi.mock('../../../../../server/auth/ended-session', () => ({ endedSessionResponse: vi.fn(async () => null) }));
// EZD-1212: a 200 starts the job runner (the Selections PDF job the approval queued).
vi.mock('../../../../../server/jobs/kick', () => ({ kickJobRunner }));

const TOKEN = 't'.repeat(43);
const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]).toString('base64');
const BODY = { email: 'jo@example.com', printedName: 'Jo Hendricks', signature: SIGNATURE, timeZone: 'America/Chicago' };
const APPROVAL = {
  printedName: 'Jo Hendricks',
  approvedAt: '2026-10-11T15:30:00+00:00',
  timeZone: 'America/Chicago',
  items: [{ label: 'Cabinet', choice: 'Shaker White' }],
};

async function post(body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  const { POST } = await import('./route');
  return POST(
    new Request(`http://localhost:3000/api/c/${TOKEN}/approve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ token: TOKEN }) },
  );
}

const codeOf = async (res: Response) => ((await res.json()) as { error: { code: string } }).error.code;

describe('EZD-1211 POST /api/c/[token]/approve', () => {
  beforeEach(() => {
    approveSend.mockReset();
    approveSend.mockResolvedValue({ status: 'approved', approval: APPROVAL });
    clientLinkAllows.mockClear();
    clientLinkAllows.mockResolvedValue(true);
    clientLinkKey.mockReset();
    clientLinkKey.mockReturnValue(null);
  });

  it('200 with the approval record; the email, the name, the PNG bytes, the time zone and the request IP go on', async () => {
    const res = await post(BODY, { 'x-forwarded-for': '203.0.113.7, 10.0.0.1' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ approval: APPROVAL });
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect(approveSend).toHaveBeenCalledTimes(1);
    const [token, input] = approveSend.mock.calls[0] as [string, Record<string, unknown>];
    expect(token).toBe(TOKEN);
    expect(input.email).toBe('jo@example.com');
    expect(input.printedName).toBe('Jo Hendricks');
    expect(input.timeZone).toBe('America/Chicago');
    expect(input.ip).toBe('203.0.113.7');
    expect(Array.from(input.signature as Uint8Array)).toEqual([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
  });

  it('a data URL signature is read the same; with no forwarded address the IP is null', async () => {
    expect((await post({ ...BODY, signature: `data:image/png;base64,${SIGNATURE}` })).status).toBe(200);
    const [, input] = approveSend.mock.calls[0] as [string, Record<string, unknown>];
    expect(Array.from(input.signature as Uint8Array)).toEqual([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    expect(input.ip).toBeNull();
  });

  it('400 for a body not of the shape, before any approval work', async () => {
    const bad: unknown[] = [
      'not json',
      [],
      {},
      { ...BODY, email: '   ' },
      { ...BODY, email: undefined },
      { ...BODY, printedName: 5 },
      { ...BODY, signature: '' },
      { ...BODY, signature: 'not base64!' },
      { ...BODY, signature: 'A'.repeat(1_333_340) },
      { ...BODY, timeZone: 5 },
      { ...BODY, extra: 1 },
    ];
    for (const b of bad) {
      const res = await post(b);
      expect(res.status).toBe(400);
      expect(await codeOf(res)).toBe('invalid_input');
    }
    expect(approveSend).not.toHaveBeenCalled();
  });

  it('each refusal has its status and code', async () => {
    const cases: [string, number, string][] = [
      ['not_found', 404, 'share_link_not_found'],
      ['invalid', 400, 'invalid_input'],
      ['mismatch', 403, 'client_email_mismatch'],
      ['throttled', 429, 'client_verify_throttled'],
      ['locked', 409, 'selection_locked'],
      ['superseded', 409, 'approval_superseded'],
      ['no_choice', 409, 'approval_needs_choice'],
    ];
    for (const [status, http, code] of cases) {
      approveSend.mockResolvedValueOnce({ status });
      const res = await post(BODY);
      expect(res.status).toBe(http);
      expect(await codeOf(res)).toBe(code);
    }
  });

  it('429 past the per-address throttle; 500 when the approval throws', async () => {
    clientLinkAllows.mockResolvedValueOnce(false);
    const throttled = await post(BODY);
    expect(throttled.status).toBe(429);
    expect(await codeOf(throttled)).toBe('too_many_requests');
    expect(approveSend).not.toHaveBeenCalled();
    approveSend.mockRejectedValueOnce(new Error('boom'));
    const failed = await post(BODY);
    expect(failed.status).toBe(500);
    expect(await codeOf(failed)).toBe('db_unavailable');
  });

  it('EZD-2101 the address key goes on to the approval; a count that cannot be taken fails closed (500, no approval)', async () => {
    clientLinkKey.mockReturnValue('k'.repeat(64));
    expect((await post(BODY)).status).toBe(200);
    const [, input] = approveSend.mock.calls[0] as [string, Record<string, unknown>];
    expect(input.ipKey).toBe('k'.repeat(64));
    approveSend.mockClear();
    clientLinkAllows.mockRejectedValueOnce(new Error('client_link_throttle_unavailable'));
    const failed = await post(BODY);
    expect(failed.status).toBe(500);
    expect(await codeOf(failed)).toBe('db_unavailable');
    expect(approveSend).not.toHaveBeenCalled();
  });

  it('EZD-1212 a 200 starts the job runner once; a refusal does not', async () => {
    kickJobRunner.mockClear();
    expect((await post(BODY)).status).toBe(200);
    expect(kickJobRunner).toHaveBeenCalledTimes(1);
    kickJobRunner.mockClear();
    approveSend.mockResolvedValueOnce({ status: 'locked' });
    expect((await post(BODY)).status).toBe(409);
    expect(kickJobRunner).not.toHaveBeenCalled();
  });
});
