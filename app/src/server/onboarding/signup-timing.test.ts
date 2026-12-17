// EZD-2104 (external audit 2026-12-11 X11; AC-EZD-2104-1, AC-EZD-2104-2, AC-EZD-2104-3): the sign-up form
// (requestSignUp) answers after the same minimum time requestSignIn uses, whether the email is new (a row is
// written and the link is emailed), already a member or invitee (signup_request answers 'unavailable') or has
// an open sign-up (EZD-2105: 'replaced', it gets a new link). Expected values: the floor is SIGN_IN_MIN_ANSWER_MS,
// 1,500 ms (EZD-2021, vault/build/assumptions/EZD-2021.md); all three answer { status: 'sent' }; the member or
// invitee is sent no email;
// an invalid form, a closed form and a throttled request answer at once. The database and the email sender are
// stubs and the clock is fake: nothing live is called.
//
// AC-EZD-2104-4 ("The gate passes.") is the gate itself, `node scripts/check.mjs`, which runs this file, the
// sign-up tests (signup.test.ts) and the unchanged sign-in timing tests (request-sign-in-timing.test.ts, which
// prove the new answerAfter argument leaves requestSignIn as it was).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-forwarded-for': '203.0.113.7' }),
}));
vi.mock('../auth/throttle', () => ({
  clientIp: (h: Headers) => h.get('x-forwarded-for'),
  throttleKey: (scope: string, value: string) => `key(${scope}:${value})`,
}));
vi.mock('../auth/admin-auth', () => ({
  discardSignup: vi.fn(),
  // EZD-2165: the cap is not reached here (signup-limits.test.ts covers it).
  signupEmailFull: vi.fn(async () => false),
  // EZD-2103: the daily cap is not reached here (signup.test.ts covers it).
  signupEmailTake: vi.fn(async () => ({ allowed: true, alert: false, day: '2026-12-14' })),
  signupRequest: vi.fn(),
  signupStatusByHash: vi.fn(),
  finishCompanySignup: vi.fn(),
  magicLinkTokenHash: vi.fn(),
}));
vi.mock('../email', () => ({
  sendEmail: vi.fn(),
  toSubjectLine: (s: string) => s,
}));
vi.mock('../auth/complete-sign-in', () => ({ completeSignIn: vi.fn() }));
vi.mock('../auth/supabase-server', () => ({ createSessionClient: vi.fn() }));
vi.mock('../errors/report', () => ({ reportError: vi.fn(async () => ({})) }));

import { discardSignup, signupRequest } from '../auth/admin-auth';
import { answerAfter, SIGN_IN_MIN_ANSWER_MS } from '../auth/min-answer-time';
import { sendEmail } from '../email';
import { requestSignUp, type SignUpRequestResult } from './signup';

const request = vi.mocked(signupRequest);
const discard = vi.mocked(discardSignup);
const send = vi.mocked(sendEmail);

const NEW = 'new@example.test';
const MEMBER = 'member@example.test';
const OPEN = 'open@example.test';
const LIMITED = 'limited@example.test';
const EMAIL_SEND_MS = 80;
const SENT = { link: '', status: 'sent', transport: 'stub', messageId: 'm1', errorCode: null } as const;

function form(email: string) {
  return { companyName: 'Harbor Remodeling', personName: 'Dana Reyes', email, terms: 'on' };
}

// Starts requestSignUp and records whether (in fake time) it has answered.
function start(raw: Parameters<typeof requestSignUp>[0]): {
  done: () => boolean;
  answer: Promise<SignUpRequestResult>;
} {
  let finished = false;
  const answer = requestSignUp(raw).then((v) => {
    finished = true;
    return v;
  });
  return { done: () => finished, answer };
}

// signup_request by email: the database answers at once for every outcome.
function databaseByEmail(): void {
  request.mockImplementation(async ({ email }) => {
    if (email === MEMBER) return { status: 'unavailable' };
    if (email === OPEN) return { status: 'replaced', signupId: 'signup-2' };
    if (email === LIMITED) return { status: 'throttled' };
    return { status: 'created', signupId: 'signup-1' };
  });
}

function emailTakes(ms: number): void {
  send.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve(SENT), ms)));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv('STRIPE_WEBHOOK_SECRET', 'whsec_test');
  vi.stubEnv('STRIPE_MODE', 'stub');
  vi.stubEnv('VERCEL_ENV', '');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('EZD-2104 requestSignUp minimum answer time (X11)', () => {
  it('the floor is the one requestSignIn uses: 1,500 ms', () => {
    expect(SIGN_IN_MIN_ANSWER_MS).toBe(1500);
  });

  it('T1 a new email, a member or invitee and an open sign-up all answer sent at the floor, none before', async () => {
    databaseByEmail();
    emailTakes(EMAIL_SEND_MS);
    const created = start(form(NEW));
    const member = start(form(MEMBER));
    const open = start(form(OPEN));

    await vi.advanceTimersByTimeAsync(1499);
    expect(created.done()).toBe(false);
    expect(member.done()).toBe(false);
    expect(open.done()).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(created.done()).toBe(true);
    expect(member.done()).toBe(true);
    expect(open.done()).toBe(true);
    expect(await created.answer).toEqual({ status: 'sent' });
    expect(await member.answer).toEqual({ status: 'sent' });
    expect(await open.answer).toEqual({ status: 'sent' });

    // AC-EZD-2104-3: the emails are unchanged. EZD-2105: an open sign-up is replaced and gets a new link; the
    // member or invitee gets none.
    expect(send.mock.calls.map(([mail]) => [mail.to, mail.idempotencyKey]).sort()).toEqual([
      [NEW, 'signup-signup-1'],
      [OPEN, 'signup-signup-2'],
    ]);
  });

  it('T2 a member or invitee alone (the database answers at once) still waits the full floor', async () => {
    databaseByEmail();
    const member = start(form(MEMBER));
    await vi.advanceTimersByTimeAsync(0);
    expect(member.done()).toBe(false);
    await vi.advanceTimersByTimeAsync(1499);
    expect(member.done()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await member.answer).toEqual({ status: 'sent' });
    expect(send).not.toHaveBeenCalled();
  });

  it('T3 an open sign-up alone still waits the full floor (EZD-2105: it is replaced and gets a new link)', async () => {
    databaseByEmail();
    const open = start(form(OPEN));
    await vi.advanceTimersByTimeAsync(1499);
    expect(open.done()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await open.answer).toEqual({ status: 'sent' });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('T4 an email send slower than the floor answers when it ends, with no extra wait', async () => {
    databaseByEmail();
    emailTakes(2200);
    const created = start(form(NEW));
    await vi.advanceTimersByTimeAsync(2199);
    expect(created.done()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(created.done()).toBe(true);
    expect(await created.answer).toEqual({ status: 'sent' });
  });

  it('T5 an invalid form answers at once and writes nothing', async () => {
    databaseByEmail();
    const out = start({ ...form('nope'), terms: null });
    await vi.advanceTimersByTimeAsync(0);
    expect(out.done()).toBe(true);
    expect(await out.answer).toEqual({ status: 'invalid', fields: ['email', 'terms'] });
    expect(request).not.toHaveBeenCalled();
  });

  it('T6 a throttled request answers at once', async () => {
    databaseByEmail();
    const out = start(form(LIMITED));
    await vi.advanceTimersByTimeAsync(0);
    expect(out.done()).toBe(true);
    expect(await out.answer).toEqual({ status: 'throttled' });
    expect(send).not.toHaveBeenCalled();
  });

  it('T7 a closed form (billing off) answers at once', async () => {
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', '');
    vi.stubEnv('STRIPE_MODE', '');
    const out = start(form(NEW));
    await vi.advanceTimersByTimeAsync(0);
    expect(out.done()).toBe(true);
    expect(await out.answer).toEqual({ status: 'closed' });
    expect(request).not.toHaveBeenCalled();
  });

  it('T8 a failed answer (the database, or the email) also waits the floor, and the unsent row is taken back', async () => {
    request.mockRejectedValueOnce(new Error('db down'));
    const dbDown = start(form(NEW));
    await vi.advanceTimersByTimeAsync(1499);
    expect(dbDown.done()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await dbDown.answer).toEqual({ status: 'unavailable' });

    databaseByEmail();
    send.mockResolvedValue({ ...SENT, status: 'failed', messageId: null, errorCode: 'x' } as never);
    const unsent = start(form(NEW));
    await vi.advanceTimersByTimeAsync(1499);
    expect(unsent.done()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await unsent.answer).toEqual({ status: 'unavailable' });
    expect(discard).toHaveBeenCalledWith('signup-1');
  });
});

describe('EZD-2104 answerAfter with an at-once result', () => {
  it('a result the caller names answers with no wait; any other result waits the minimum', async () => {
    let fast = false;
    let slow = false;
    void answerAfter(1500, async () => 'now', (r) => r === 'now').then(() => {
      fast = true;
    });
    void answerAfter(1500, async () => 'later', (r) => r === 'now').then(() => {
      slow = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(fast).toBe(true);
    expect(slow).toBe(false);
    await vi.advanceTimersByTimeAsync(1499);
    expect(slow).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(slow).toBe(true);
  });

  it('a throw waits the minimum even when a result would answer at once', async () => {
    let settled = false;
    const p = answerAfter(
      1500,
      async (): Promise<string> => {
        throw new Error('boom');
      },
      () => true,
    ).catch((e: Error) => {
      settled = true;
      return e.message;
    });
    await vi.advanceTimersByTimeAsync(1499);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await p).toBe('boom');
  });
});
