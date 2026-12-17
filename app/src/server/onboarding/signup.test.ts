// EZD-1713 (AC-EZD-1713-1; CLAUDE.md rule 5; vault/build/assumptions/EZD-1713.md Settled rows). Expected values:
// "Abuse limits" (sign-up is open only when billing is configured; the company is made only after the emailed
// link is opened); "Sign-up against the invite-only hook" (a company_signup row, then an emailed link through
// EZD-008a); the wording row (subject "Finish setting up {company} on EZ Draft", button "Finish signing up");
// Q-0237 (the trial is 14 days). The database, the email sender, Stripe and Auth are stubs: nothing live is called.
// EZD-2103 (AC-EZD-2103-1..3; Q-0175; Q-0243; vault/build/assumptions/EZD-2103.md): the security check before
// signup_request (Cloudflare's check is a stub: no test contacts Cloudflare), the fixed subject "Finish signing up
// for EZ Draft", and the site-wide cap of 100 sign-up emails a day with one alert.
// AC-EZD-2103-4 ("The gate passes.") is the gate itself, `node scripts/check.mjs`, which runs this file, the cap's
// database test (signup-email-cap.db.test.ts), turnstile-verify.test.ts and the browser cases in e2e/captcha.spec.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({ order: [] as string[] }));

// EZD-2106: after() throws outside a request scope, as the real one does, unless a test gives it a scope.
const afterFn = vi.hoisted(() => ({
  impl: null as null | ((task: () => unknown) => void),
  tasks: [] as (() => unknown)[],
}));
vi.mock('next/server', () => ({
  after: (task: () => unknown) => {
    if (afterFn.impl === null) throw new Error('after() was called outside a request scope');
    afterFn.impl(task);
  },
}));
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
// EZD-2104: the minimum answer time has its own test (signup-timing.test.ts); here answers come at once.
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

import {
  discardSignup,
  finishCompanySignup,
  magicLinkTokenHash,
  signupEmailTake,
  signupRequest,
  signupStatusByHash,
} from '../auth/admin-auth';
import { verifyTurnstile } from '../auth/turnstile-verify';
import { completeSignIn } from '../auth/complete-sign-in';
import { createSessionClient } from '../auth/supabase-server';
import { stubStripeBilling, TRIAL_DAYS } from '../billing/stripe';
import { sendEmail } from '../email';
import { reportError } from '../errors/report';
import { finishSignUp, requestSignUp, SIGNUP_EMAILS_PER_DAY, signUpOpen } from './signup';
import { isSignupToken, newSignupToken, signupLink, signupTokenHash } from './signup-token';

const request = vi.mocked(signupRequest);
const discard = vi.mocked(discardSignup);
const take = vi.mocked(signupEmailTake);
const verify = vi.mocked(verifyTurnstile);
const statusByHash = vi.mocked(signupStatusByHash);
const finishDb = vi.mocked(finishCompanySignup);
const magic = vi.mocked(magicLinkTokenHash);
const complete = vi.mocked(completeSignIn);
const sessionClient = vi.mocked(createSessionClient);
const send = vi.mocked(sendEmail);
const report = vi.mocked(reportError);

const FORM = {
  companyName: 'Harbor Remodeling',
  personName: 'Dana Reyes',
  email: 'Dana@Harbor.Example',
  terms: 'on',
};
const SENT = { link: '', status: 'sent', transport: 'stub', messageId: 'm1', errorCode: null } as const;
const DAY_MS = 24 * 60 * 60 * 1000;

function billingOn(): void {
  vi.stubEnv('STRIPE_WEBHOOK_SECRET', 'whsec_test');
  vi.stubEnv('STRIPE_MODE', 'stub');
}

beforeEach(() => {
  calls.order = [];
  vi.stubEnv('STRIPE_WEBHOOK_SECRET', '');
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MODE', '');
  vi.stubEnv('STRIPE_PRICE_BASE', '');
  vi.stubEnv('VERCEL_ENV', '');
  vi.stubEnv('VERCEL_URL', '');
  // EZD-2103: no Turnstile key (the check is off, Q-0243) and the daily cap not reached, unless a test says so.
  vi.stubEnv('TURNSTILE_SITE_KEY', '');
  vi.stubEnv('TURNSTILE_SECRET_KEY', '');
  take.mockResolvedValue({ allowed: true, alert: false, day: '2026-12-14' });
});

afterEach(() => {
  afterFn.impl = null;
  afterFn.tasks = [];
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('EZD-1713 signUpOpen (Settled "Abuse limits": open only when billing is configured)', () => {
  it('is closed with no Stripe settings, and with a webhook secret alone', () => {
    expect(signUpOpen({})).toBe(false);
    expect(signUpOpen({ STRIPE_WEBHOOK_SECRET: 'whsec_x' })).toBe(false);
  });

  it('is open with the test stub, and live once the secret key and the base price are both set', () => {
    expect(signUpOpen({ STRIPE_WEBHOOK_SECRET: 'whsec_x', STRIPE_MODE: 'stub' })).toBe(true);
    expect(signUpOpen({ STRIPE_WEBHOOK_SECRET: 'whsec_x', STRIPE_SECRET_KEY: 'sk_x' })).toBe(false);
    expect(
      signUpOpen({ STRIPE_WEBHOOK_SECRET: 'whsec_x', STRIPE_SECRET_KEY: 'sk_x', STRIPE_PRICE_BASE: 'price_x' }),
    ).toBe(true);
  });
});

describe('EZD-1713 sign-up link token', () => {
  it('is 43 base64url characters, new each time, and only its sha-256 is the lookup key', () => {
    const a = newSignupToken();
    const b = newSignupToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
    expect(isSignupToken(a)).toBe(true);
    expect(isSignupToken('not-a-token')).toBe(false);
    expect(isSignupToken(`${a}x`)).toBe(false);
    expect(signupTokenHash(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(signupTokenHash(a)).not.toContain(a);
    expect(signupLink(a, { VERCEL_ENV: 'production' })).toBe(
      `https://ezdraft.ezcontractorbinder.com/sign-up/${a}`,
    );
  });
});

describe('EZD-1713 requestSignUp', () => {
  it('with billing off, sign-up is closed: nothing is written and no email goes out', async () => {
    expect(await requestSignUp(FORM)).toEqual({ status: 'closed' });
    expect(request).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('names the bad fields and writes nothing', async () => {
    billingOn();
    expect(await requestSignUp({ ...FORM, email: 'nope', terms: null })).toEqual({
      status: 'invalid',
      fields: ['email', 'terms'],
    });
    expect(request).not.toHaveBeenCalled();
  });

  it('writes the row with the token hash and the keyed address, then emails the link (settled wording)', async () => {
    billingOn();
    request.mockResolvedValue({ status: 'created', signupId: 'signup-1' });
    send.mockResolvedValue(SENT);
    expect(await requestSignUp(FORM)).toEqual({ status: 'sent' });

    const written = request.mock.calls[0][0];
    expect(written).toMatchObject({
      email: 'dana@harbor.example',
      companyName: 'Harbor Remodeling',
      personName: 'Dana Reyes',
      ipKeyHash: 'key(ip:203.0.113.7)',
    });
    expect(written.tokenHash).toMatch(/^[0-9a-f]{64}$/);

    expect(send).toHaveBeenCalledTimes(1);
    const mail = send.mock.calls[0][0];
    expect(mail.to).toBe('dana@harbor.example');
    expect(mail.sentBy).toBeNull();
    // EZD-2103 (AC-EZD-2103-2): a fixed line with nothing typed on the form in it.
    expect(mail.subject).toBe('Finish signing up for EZ Draft');
    for (const typed of ['Harbor', 'Dana', 'harbor.example']) expect(mail.subject).not.toContain(typed);
    expect(mail.link.label).toBe('Finish signing up');
    expect(mail.idempotencyKey).toBe('signup-signup-1');
    // The link carries the token whose hash was stored, and nothing else was stored.
    const token = mail.link.url.split('/sign-up/')[1];
    expect(isSignupToken(token)).toBe(true);
    expect(signupTokenHash(token)).toBe(written.tokenHash);
    expect(JSON.stringify(written)).not.toContain(token);
  });

  it('answers the same for a known email, and sends it no email', async () => {
    billingOn();
    request.mockResolvedValue({ status: 'unavailable' });
    expect(await requestSignUp(FORM)).toEqual({ status: 'sent' });
    expect(send).not.toHaveBeenCalled();
  });

  it('says so when the address is over its limit, and sends no email', async () => {
    billingOn();
    request.mockResolvedValue({ status: 'throttled' });
    expect(await requestSignUp(FORM)).toEqual({ status: 'throttled' });
    expect(send).not.toHaveBeenCalled();
  });

  it('a failed write or a failed send is unavailable, reported by code only', async () => {
    billingOn();
    request.mockRejectedValue(new Error('signup_request_failed'));
    expect(await requestSignUp(FORM)).toEqual({ status: 'unavailable' });
    expect(send).not.toHaveBeenCalled();

    request.mockResolvedValue({ status: 'created', signupId: 'signup-2' });
    send.mockResolvedValue({ ...SENT, status: 'failed', errorCode: 'email_provider_error' });
    expect(await requestSignUp(FORM)).toEqual({ status: 'unavailable' });

    for (const [error] of report.mock.calls) {
      expect((error as Error).message).not.toContain('harbor');
    }
  });

  it('a send that fails or throws takes the row back, so a retry for the same email is created and emailed', async () => {
    billingOn();
    request.mockResolvedValueOnce({ status: 'created', signupId: 'signup-3' });
    send.mockResolvedValueOnce({ ...SENT, status: 'failed', errorCode: 'email_provider_error' });
    expect(await requestSignUp(FORM)).toEqual({ status: 'unavailable' });
    expect(discard.mock.calls).toEqual([['signup-3']]);

    request.mockResolvedValueOnce({ status: 'created', signupId: 'signup-4' });
    send.mockRejectedValueOnce(new Error('boom'));
    expect(await requestSignUp(FORM)).toEqual({ status: 'unavailable' });
    expect(discard.mock.calls).toEqual([['signup-3'], ['signup-4']]);

    // The retry: a new row, a new link, the email goes out, nothing is taken back.
    request.mockResolvedValueOnce({ status: 'created', signupId: 'signup-5' });
    send.mockResolvedValueOnce(SENT);
    expect(await requestSignUp(FORM)).toEqual({ status: 'sent' });
    expect(send).toHaveBeenCalledTimes(3);
    expect(send.mock.calls[2][0].to).toBe('dana@harbor.example');
    expect(send.mock.calls[2][0].idempotencyKey).toBe('signup-signup-5');
    expect(discard).toHaveBeenCalledTimes(2);
  });

  it('a row that cannot be taken back is still unavailable, reported by code', async () => {
    billingOn();
    request.mockResolvedValueOnce({ status: 'created', signupId: 'signup-6' });
    send.mockResolvedValueOnce({ ...SENT, status: 'failed', errorCode: 'email_provider_error' });
    discard.mockRejectedValueOnce(new Error('signup_discard_failed'));
    expect(await requestSignUp(FORM)).toEqual({ status: 'unavailable' });
    expect(report.mock.calls.map(([e]) => (e as Error).message)).toContain('signup_discard_failed');
  });
});

describe('EZD-2103 signUpOpen needs the security check (AC-EZD-2103-1)', () => {
  const BILLING = { STRIPE_WEBHOOK_SECRET: 'whsec_x', STRIPE_MODE: 'stub' };
  const LIVE = { STRIPE_WEBHOOK_SECRET: 'whsec_x', STRIPE_SECRET_KEY: 'sk_x', STRIPE_PRICE_BASE: 'price_x' };

  it('in production sign-up stays closed until the Turnstile secret is set', () => {
    const production = { ...LIVE, VERCEL_ENV: 'production' };
    expect(signUpOpen(production)).toBe(false);
    expect(signUpOpen({ ...production, TURNSTILE_SITE_KEY: '0xSITE' })).toBe(false);
    expect(signUpOpen({ ...production, TURNSTILE_SITE_KEY: '0xSITE', TURNSTILE_SECRET_KEY: ' ' })).toBe(false);
    expect(signUpOpen({ ...production, TURNSTILE_SECRET_KEY: '0xSECRET' })).toBe(false);
    expect(signUpOpen({ ...production, TURNSTILE_SITE_KEY: '0xSITE', TURNSTILE_SECRET_KEY: '0xSECRET' })).toBe(
      true,
    );
  });

  it('outside production it is open with no key (the check is off, Q-0243) and closed with only one', () => {
    expect(signUpOpen(BILLING)).toBe(true);
    expect(signUpOpen({ ...BILLING, VERCEL_ENV: 'preview' })).toBe(true);
    expect(signUpOpen({ ...BILLING, TURNSTILE_SITE_KEY: '0xSITE' })).toBe(false);
    expect(signUpOpen({ ...BILLING, TURNSTILE_SECRET_KEY: '0xSECRET' })).toBe(false);
    expect(signUpOpen({ ...BILLING, TURNSTILE_SITE_KEY: '0xSITE', TURNSTILE_SECRET_KEY: '0xSECRET' })).toBe(true);
  });

  it('the keys never open sign-up while billing is off', () => {
    expect(signUpOpen({ TURNSTILE_SITE_KEY: '0xSITE', TURNSTILE_SECRET_KEY: '0xSECRET' })).toBe(false);
  });
});

describe('EZD-2103 requestSignUp checks the security check first (AC-EZD-2103-1)', () => {
  function checkOn(): void {
    billingOn();
    vi.stubEnv('TURNSTILE_SITE_KEY', '0xSITE');
    vi.stubEnv('TURNSTILE_SECRET_KEY', '0xSECRET');
  }

  it('with no key the check is off: nothing is verified and the sign-up goes through', async () => {
    billingOn();
    request.mockResolvedValue({ status: 'created', signupId: 'signup-1' });
    send.mockResolvedValue(SENT);
    expect(await requestSignUp(FORM)).toEqual({ status: 'sent' });
    expect(verify).not.toHaveBeenCalled();
  });

  it('a good token is checked with the secret and the address before signup_request is called', async () => {
    checkOn();
    verify.mockImplementation(async () => {
      calls.order.push('check');
      return 'ok';
    });
    request.mockImplementation(async () => {
      calls.order.push('write');
      return { status: 'created', signupId: 'signup-1' };
    });
    send.mockResolvedValue(SENT);
    expect(await requestSignUp({ ...FORM, captchaToken: 'token-1' })).toEqual({ status: 'sent' });
    expect(calls.order).toEqual(['check', 'write']);
    expect(verify.mock.calls).toEqual([[{ secret: '0xSECRET', token: 'token-1', ip: '203.0.113.7' }]]);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('a refused token gets the security-check answer: nothing is written, counted or sent', async () => {
    checkOn();
    verify.mockResolvedValue('failed');
    expect(await requestSignUp({ ...FORM, captchaToken: 'bad' })).toEqual({ status: 'captcha_failed' });
    expect(request).not.toHaveBeenCalled();
    expect(take).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('no token, or one that is not text, is handed on as none and refused the same way', async () => {
    checkOn();
    verify.mockImplementation(async ({ token }) => (token === null ? 'failed' : 'ok'));
    expect(await requestSignUp(FORM)).toEqual({ status: 'captcha_failed' });
    expect(await requestSignUp({ ...FORM, captchaToken: { a: 1 } })).toEqual({ status: 'captcha_failed' });
    expect(verify.mock.calls.map(([input]) => input.token)).toEqual([null, null]);
    expect(request).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('a check that could not be made is never a pass: unavailable, reported by code, nothing written', async () => {
    checkOn();
    verify.mockResolvedValue('unavailable');
    expect(await requestSignUp({ ...FORM, captchaToken: 'token-1' })).toEqual({ status: 'unavailable' });
    expect(report.mock.calls.map(([e]) => (e as Error).message)).toEqual(['signup_captcha_unavailable']);
    expect(request).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('a bad form is answered before the check, so a token is not used up on it', async () => {
    checkOn();
    expect(await requestSignUp({ ...FORM, email: 'nope', captchaToken: 'token-1' })).toEqual({
      status: 'invalid',
      fields: ['email'],
    });
    expect(verify).not.toHaveBeenCalled();
  });

  it('with only one key set, sign-up is closed and nothing is checked or written', async () => {
    billingOn();
    vi.stubEnv('TURNSTILE_SITE_KEY', '0xSITE');
    expect(await requestSignUp({ ...FORM, captchaToken: 'token-1' })).toEqual({ status: 'closed' });
    expect(verify).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });
});

describe('EZD-2103 the site-wide daily cap on sign-up emails (AC-EZD-2103-3)', () => {
  it('the cap is 100 a day (vault/build/assumptions/EZD-2103.md) and each new sign-up email takes one', async () => {
    expect(SIGNUP_EMAILS_PER_DAY).toBe(100);
    billingOn();
    request.mockResolvedValue({ status: 'created', signupId: 'signup-1' });
    send.mockResolvedValue(SENT);
    expect(await requestSignUp(FORM)).toEqual({ status: 'sent' });
    expect(take.mock.calls).toEqual([[100]]);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('a request that sends no email (a known email, a limited address) takes nothing', async () => {
    billingOn();
    for (const status of ['unavailable', 'throttled'] as const) {
      request.mockResolvedValue({ status });
      await requestSignUp(FORM);
    }
    expect(take).not.toHaveBeenCalled();
  });

  it('at the cap the form says no email can be sent (EZD-2165), no email goes out and the row is taken back', async () => {
    billingOn();
    request.mockResolvedValue({ status: 'created', signupId: 'signup-7' });
    take.mockResolvedValue({ allowed: false, alert: true, day: '2026-12-14' });
    expect(await requestSignUp(FORM)).toEqual({ status: 'email_limit' });
    expect(send).not.toHaveBeenCalled();
    expect(discard.mock.calls).toEqual([['signup-7']]);
  });

  it('one alert is raised for the day: only the request the database hands the alert to reports it', async () => {
    billingOn();
    request.mockResolvedValue({ status: 'created', signupId: 'signup-8' });
    take.mockResolvedValueOnce({ allowed: false, alert: true, day: '2026-12-14' });
    take.mockResolvedValue({ allowed: false, alert: false, day: '2026-12-14' });
    // EZD-2165: at the cap the answer is the limit line, not 'sent'.
    for (let i = 0; i < 3; i += 1) expect(await requestSignUp(FORM)).toEqual({ status: 'email_limit' });
    expect(report).toHaveBeenCalledTimes(1);
    const [error, context] = report.mock.calls[0];
    expect((error as Error).message).toBe('signup_email_daily_cap_reached');
    // The day is in the place, so the next day's alert is a new one and not a repeat of this one.
    expect(context).toEqual({ source: 'function', location: 'onboarding.sign_up.daily_cap.2026-12-14' });
    expect(send).not.toHaveBeenCalled();
  });

  it('a count that cannot be taken sends nothing: unavailable, reported by code, the row taken back', async () => {
    billingOn();
    request.mockResolvedValue({ status: 'created', signupId: 'signup-9' });
    take.mockRejectedValue(new Error('signup_email_take_failed'));
    expect(await requestSignUp(FORM)).toEqual({ status: 'unavailable' });
    expect(send).not.toHaveBeenCalled();
    expect(discard.mock.calls).toEqual([['signup-9']]);
    expect(report.mock.calls.map(([e]) => (e as Error).message)).toEqual(['signup_email_take_failed']);
  });
});

describe('EZD-1713 finishSignUp', () => {
  const token = newSignupToken();
  const LIVE = {
    live: true,
    signupId: 'signup-9',
    companyName: 'Harbor Remodeling',
    personName: 'Dana Reyes',
    email: 'dana@harbor.example',
  } as const;
  const CREATED = {
    status: 'created',
    tenantId: 't1',
    appUserId: 'u1',
    membershipId: 'm1',
    email: 'dana@harbor.example',
  } as const;
  const verifyOtp = vi.fn();
  const signOut = vi.fn();

  beforeEach(() => {
    statusByHash.mockImplementation(async () => {
      calls.order.push('status');
      return LIVE;
    });
    finishDb.mockImplementation(async () => {
      calls.order.push('company');
      return CREATED;
    });
    magic.mockImplementation(async () => {
      calls.order.push('link');
      return { tokenHash: 'hashed', type: 'signup' };
    });
    verifyOtp.mockReset().mockImplementation(async () => {
      calls.order.push('session');
      return { error: null };
    });
    signOut.mockReset();
    sessionClient.mockReturnValue({ auth: { verifyOtp, signOut } } as never);
    complete.mockResolvedValue('ok');
  });

  it('refuses a malformed token, and any token while sign-up is closed, without reading anything', async () => {
    billingOn();
    expect(await finishSignUp('not-a-token')).toBe('refused');
    vi.stubEnv('STRIPE_MODE', '');
    expect(await finishSignUp(token)).toBe('refused');
    expect(statusByHash).not.toHaveBeenCalled();
    expect(finishDb).not.toHaveBeenCalled();
  });

  it('a dead link is refused: no trial, no company, no session', async () => {
    billingOn();
    statusByHash.mockResolvedValue({ live: false });
    expect(await finishSignUp(token)).toBe('refused');
    expect(finishDb).not.toHaveBeenCalled();
    expect(magic).not.toHaveBeenCalled();
  });

  it('makes the company with a 14-day trial, and only then the session', async () => {
    billingOn();
    const before = Date.now();
    expect(await finishSignUp(token)).toBe('signed_in');
    expect(calls.order).toEqual(['status', 'company', 'link', 'session']);

    expect(statusByHash).toHaveBeenCalledWith(signupTokenHash(token));
    const args = finishDb.mock.calls[0][0];
    expect(args.tokenHash).toBe(signupTokenHash(token));
    expect(args.customer).toMatch(/^cus_[A-Za-z0-9]+$/);
    expect(args.subscription).toMatch(/^sub_[A-Za-z0-9]+$/);
    const trialEnd = new Date(args.trialEndsAt).getTime();
    expect(trialEnd).toBeGreaterThanOrEqual(before + 14 * DAY_MS);
    expect(trialEnd).toBeLessThanOrEqual(Date.now() + 14 * DAY_MS);

    expect(magic).toHaveBeenCalledWith('dana@harbor.example');
    expect(verifyOtp).toHaveBeenCalledWith({ token_hash: 'hashed', type: 'signup' });
  });

  it('a link used in the meantime is refused and no session is made', async () => {
    billingOn();
    finishDb.mockResolvedValue({ status: 'refused' });
    expect(await finishSignUp(token)).toBe('refused');
    expect(magic).not.toHaveBeenCalled();
  });

  it('when the session cannot be made the company still stands: created, reported, signed out here', async () => {
    billingOn();
    verifyOtp.mockResolvedValue({ error: { message: 'x' } });
    expect(await finishSignUp(token)).toBe('created');
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(report).toHaveBeenCalledTimes(1);
    expect((report.mock.calls[0][0] as Error).message).toBe('signup_session_failed');
  });

  it('a failed company step rejects, so the action answers unavailable and the link still works', async () => {
    billingOn();
    finishDb.mockRejectedValue(new Error('finish_company_signup_failed'));
    await expect(finishSignUp(token)).rejects.toThrow('finish_company_signup_failed');
    expect(magic).not.toHaveBeenCalled();
  });
});

describe('EZD-1713 the Stripe stub\'s trial start (Q-0237: 14 days, no card)', () => {
  it('answers ids in Stripe\'s shape, the same for the same sign-up, with the trial ending in 14 days', async () => {
    expect(TRIAL_DAYS).toBe(14);
    const stripe = stubStripeBilling();
    const input = { company: 'Harbor Remodeling', email: 'dana@harbor.example' };
    const before = Date.now();
    const a = await stripe.startTrial({ ...input, key: 'signup-1' });
    const again = await stripe.startTrial({ ...input, key: 'signup-1' });
    const other = await stripe.startTrial({ ...input, key: 'signup-2' });
    expect(a.customer).toMatch(/^cus_[A-Za-z0-9]{1,250}$/);
    expect(a.subscription).toMatch(/^sub_[A-Za-z0-9]{1,250}$/);
    expect(again.customer).toBe(a.customer);
    expect(again.subscription).toBe(a.subscription);
    expect(other.customer).not.toBe(a.customer);
    expect(a.trialEndsAt.getTime()).toBeGreaterThanOrEqual(before + 14 * DAY_MS);
    expect(a.trialEndsAt.getTime()).toBeLessThanOrEqual(Date.now() + 14 * DAY_MS);
  });
});

describe('EZD-2106 sign-up never opens on the test stub in production (AC-EZD-2106-1, -3)', () => {
  const STUB = { STRIPE_WEBHOOK_SECRET: 'whsec_secret_value', STRIPE_MODE: 'stub' };
  const KEYS = { TURNSTILE_SITE_KEY: '0xSITE', TURNSTILE_SECRET_KEY: '0xSECRET' };
  const PRODUCTION = { ...STUB, ...KEYS, VERCEL_ENV: 'production' };

  // The once-per-process mark lives in the module, so each test loads its own copy.
  async function fresh() {
    vi.resetModules();
    const mod = await import('./signup');
    const { reportError: freshReport } = await import('../errors/report');
    return { mod, report: vi.mocked(freshReport) };
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('production with STRIPE_MODE=stub and no secret key: sign-up is closed', async () => {
    const { mod } = await fresh();
    expect(mod.signUpOpen(PRODUCTION)).toBe(false);
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', 'whsec_secret_value');
    vi.stubEnv('STRIPE_MODE', 'stub');
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('TURNSTILE_SITE_KEY', '0xSITE');
    vi.stubEnv('TURNSTILE_SECRET_KEY', '0xSECRET');
    expect(await mod.requestSignUp(FORM)).toEqual({ status: 'closed' });
    expect(await mod.finishSignUp(newSignupToken())).toBe('refused');
  });

  it('production with STRIPE_MODE=stub and a secret key runs live: it needs the base price like live billing', async () => {
    const { mod } = await fresh();
    const live = { ...PRODUCTION, STRIPE_SECRET_KEY: 'sk_secret_value' };
    expect(mod.signUpOpen(live)).toBe(false);
    expect(mod.signUpOpen({ ...live, STRIPE_PRICE_BASE: 'price_x' })).toBe(true);
  });

  it('the refused stub is reported once, by a fixed code with no secret in it', async () => {
    const { mod, report: freshReport } = await fresh();
    const live = { ...PRODUCTION, STRIPE_SECRET_KEY: 'sk_secret_value' };
    mod.signUpOpen(PRODUCTION);
    mod.signUpOpen(live);
    await mod.reportStubModeRefused(PRODUCTION);
    await settle();
    mod.signUpOpen(PRODUCTION);
    await settle();
    expect(freshReport).toHaveBeenCalledTimes(1);
    const [error, ctx] = freshReport.mock.calls[0]!;
    expect((error as Error).message).toBe('billing_stub_mode_refused_in_production');
    expect(ctx).toEqual({ source: 'function', location: 'onboarding.sign_up' });
    const sent = JSON.stringify([(error as Error).message, ctx]);
    expect(sent).not.toContain('whsec_secret_value');
    expect(sent).not.toContain('sk_secret_value');
    expect(sent).not.toContain('0xSECRET');
  });

  it('inside a request the report is scheduled through after(), once, and sent when the task runs', async () => {
    const { mod, report: freshReport } = await fresh();
    afterFn.impl = (task) => void afterFn.tasks.push(task);
    expect(mod.signUpOpen(PRODUCTION)).toBe(false);
    expect(mod.signUpOpen(PRODUCTION)).toBe(false);
    await settle();
    // Scheduled once; nothing is sent until the request's after() task runs.
    expect(afterFn.tasks).toHaveLength(1);
    expect(freshReport).not.toHaveBeenCalled();
    await afterFn.tasks[0]!();
    expect(freshReport).toHaveBeenCalledTimes(1);
    expect((freshReport.mock.calls[0]![0] as Error).message).toBe('billing_stub_mode_refused_in_production');
    // Sent: a later request schedules nothing more.
    mod.signUpOpen(PRODUCTION);
    expect(afterFn.tasks).toHaveLength(1);
  });

  it('a report that could not be sent is tried again by a later request', async () => {
    const { mod, report: freshReport } = await fresh();
    afterFn.impl = (task) => void afterFn.tasks.push(task);
    freshReport.mockResolvedValueOnce({ sentryEventId: null, alert: 'store_unavailable', alertId: null });
    mod.signUpOpen(PRODUCTION);
    await afterFn.tasks[0]!();
    freshReport.mockRejectedValueOnce(new Error('report failed'));
    mod.signUpOpen(PRODUCTION);
    expect(afterFn.tasks).toHaveLength(2);
    await afterFn.tasks[1]!();
    mod.signUpOpen(PRODUCTION);
    expect(afterFn.tasks).toHaveLength(3);
    await afterFn.tasks[2]!();
    expect(freshReport).toHaveBeenCalledTimes(3);
    mod.signUpOpen(PRODUCTION);
    expect(afterFn.tasks).toHaveLength(3);
  });

  it('nothing is reported outside production or without the stub setting', async () => {
    const { mod, report: freshReport } = await fresh();
    expect(mod.signUpOpen(STUB)).toBe(true);
    expect(mod.signUpOpen({ ...STUB, VERCEL_ENV: 'preview' })).toBe(true);
    mod.signUpOpen({ STRIPE_WEBHOOK_SECRET: 'whsec_x', STRIPE_SECRET_KEY: 'sk_x', VERCEL_ENV: 'production', ...KEYS });
    await settle();
    expect(freshReport).not.toHaveBeenCalled();
  });
});
