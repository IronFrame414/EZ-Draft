// EZD-2105 (external security audit 2026-12-11 X12; AC-EZD-2105-1, AC-EZD-2105-2; CLAUDE.md rule 5): the sign-up
// form when the email already has an open sign-up. Expected values, from the acceptance criteria: the request
// that replaced the open row ('replaced') is sent a new link whose token is the one just stored, with the usual
// 'sent' answer; the daily cap (100, EZD-2103) counts it; the per-address limit answers 'throttled' and sends
// nothing; an email that can already sign in gets no email and the same 'sent' answer as before.
// The database, the email sender and the security check are stubs: nothing live is called.
// AC-EZD-2105-3 is signup-replace.db.test.ts; AC-EZD-2105-4 ("The gate passes.") is the gate itself.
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
  signupEmailFull: vi.fn(),
  signupEmailTake: vi.fn(),
  signupRequest: vi.fn(),
  signupStatusByHash: vi.fn(),
  finishCompanySignup: vi.fn(),
  magicLinkTokenHash: vi.fn(),
}));
vi.mock('../auth/min-answer-time', () => ({
  SIGN_IN_MIN_ANSWER_MS: 0,
  answerAfter: (_minMs: number, work: () => Promise<unknown>) => work(),
}));
vi.mock('../auth/turnstile-verify', () => ({ verifyTurnstile: vi.fn() }));
vi.mock('../email', () => ({
  sendEmail: vi.fn(),
  toSubjectLine: (s: string) => s,
}));
vi.mock('../auth/complete-sign-in', () => ({ completeSignIn: vi.fn() }));
vi.mock('../auth/supabase-server', () => ({ createSessionClient: vi.fn() }));
vi.mock('../errors/report', () => ({ reportError: vi.fn(async () => ({})) }));

import { discardSignup, signupEmailTake, signupRequest } from '../auth/admin-auth';
import { sendEmail } from '../email';
import { requestSignUp } from './signup';
import { isSignupToken, signupTokenHash } from './signup-token';

const request = vi.mocked(signupRequest);
const discard = vi.mocked(discardSignup);
const take = vi.mocked(signupEmailTake);
const send = vi.mocked(sendEmail);

const FORM = {
  companyName: 'Harbor Remodeling',
  personName: 'Dana Reyes',
  email: 'Dana@Harbor.Example',
  terms: 'on',
};
const SENT = { link: '', status: 'sent', transport: 'stub', messageId: 'm1', errorCode: null } as const;

beforeEach(() => {
  vi.stubEnv('STRIPE_WEBHOOK_SECRET', 'whsec_test');
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MODE', 'stub');
  vi.stubEnv('STRIPE_PRICE_BASE', '');
  vi.stubEnv('VERCEL_ENV', '');
  vi.stubEnv('VERCEL_URL', '');
  vi.stubEnv('TURNSTILE_SITE_KEY', '');
  vi.stubEnv('TURNSTILE_SECRET_KEY', '');
  take.mockResolvedValue({ allowed: true, alert: false, day: '2026-12-14' });
  send.mockResolvedValue(SENT);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('EZD-2105 requestSignUp for an email with an open sign-up', () => {
  it('sends a new link for the replacing request: the new names and token are what was stored (AC-1)', async () => {
    request.mockResolvedValue({ status: 'replaced', signupId: 'signup-2' });
    expect(await requestSignUp(FORM)).toEqual({ status: 'sent' });

    expect(request).toHaveBeenCalledTimes(1);
    const written = request.mock.calls[0][0];
    expect(written).toMatchObject({
      email: 'dana@harbor.example',
      companyName: 'Harbor Remodeling',
      personName: 'Dana Reyes',
      ipKeyHash: 'key(ip:203.0.113.7)',
    });

    expect(send).toHaveBeenCalledTimes(1);
    const mail = send.mock.calls[0][0];
    expect(mail.to).toBe('dana@harbor.example');
    expect(mail.subject).toBe('Finish signing up for EZ Draft');
    expect(mail.link?.label).toBe('Finish signing up');
    // The emailed link carries the token whose hash replaced the old one.
    const token = mail.link?.url.split('/sign-up/')[1] ?? '';
    expect(isSignupToken(token)).toBe(true);
    expect(signupTokenHash(token)).toBe(written.tokenHash);
    // Keyed by the new row, so it is not dropped as a repeat of the replaced sign-up's email.
    expect(mail.idempotencyKey).toBe('signup-signup-2');
    expect(discard).not.toHaveBeenCalled();
  });

  it('two requests for the same email store two different tokens and send two links', async () => {
    request.mockResolvedValueOnce({ status: 'created', signupId: 'signup-1' });
    request.mockResolvedValueOnce({ status: 'replaced', signupId: 'signup-2' });
    expect(await requestSignUp({ ...FORM, companyName: 'Made Up Co', personName: 'Not Dana' })).toEqual({
      status: 'sent',
    });
    expect(await requestSignUp(FORM)).toEqual({ status: 'sent' });
    const [first, second] = request.mock.calls.map(([input]) => input);
    expect(first.tokenHash).not.toBe(second.tokenHash);
    expect(second.companyName).toBe('Harbor Remodeling');
    expect(send.mock.calls.map(([mail]) => mail.idempotencyKey)).toEqual(['signup-signup-1', 'signup-signup-2']);
    const links = send.mock.calls.map(([mail]) => mail.link?.url);
    expect(links[0]).not.toBe(links[1]);
  });

  it('the daily cap counts the replacing request (AC-2: 100 a day)', async () => {
    request.mockResolvedValue({ status: 'replaced', signupId: 'signup-2' });
    expect(await requestSignUp(FORM)).toEqual({ status: 'sent' });
    expect(take.mock.calls).toEqual([[100]]);
  });

  it('at the daily cap the replacing request sends nothing, says so (EZD-2165) and its row is taken back (AC-2)', async () => {
    request.mockResolvedValue({ status: 'replaced', signupId: 'signup-2' });
    take.mockResolvedValue({ allowed: false, alert: false, day: '2026-12-14' });
    expect(await requestSignUp(FORM)).toEqual({ status: 'email_limit' });
    expect(send).not.toHaveBeenCalled();
    expect(discard.mock.calls).toEqual([['signup-2']]);
  });

  it('a replacing request whose email could not be sent is taken back, so a retry sends a new link', async () => {
    request.mockResolvedValue({ status: 'replaced', signupId: 'signup-2' });
    send.mockResolvedValue({ ...SENT, status: 'failed', errorCode: 'smtp' } as never);
    expect(await requestSignUp(FORM)).toEqual({ status: 'unavailable' });
    expect(discard.mock.calls).toEqual([['signup-2']]);
  });

  it('over the per-address limit it says so, sends nothing and takes nothing from the cap (AC-2)', async () => {
    request.mockResolvedValue({ status: 'throttled' });
    expect(await requestSignUp(FORM)).toEqual({ status: 'throttled' });
    expect(send).not.toHaveBeenCalled();
    expect(take).not.toHaveBeenCalled();
  });

  it('an email that can already sign in still gets no email, with the same answer as before (AC-2)', async () => {
    request.mockResolvedValue({ status: 'unavailable' });
    expect(await requestSignUp(FORM)).toEqual({ status: 'sent' });
    expect(send).not.toHaveBeenCalled();
    expect(take).not.toHaveBeenCalled();
    expect(discard).not.toHaveBeenCalled();
  });
});
