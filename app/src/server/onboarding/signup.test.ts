// EZD-1713 (AC-EZD-1713-1; CLAUDE.md rule 5; vault/build/assumptions/EZD-1713.md Settled rows). Expected values:
// "Abuse limits" (sign-up is open only when billing is configured; the company is made only after the emailed
// link is opened); "Sign-up against the invite-only hook" (a company_signup row, then an emailed link through
// EZD-008a); the wording row (subject "Finish setting up {company} on EZ Draft", button "Finish signing up");
// Q-0237 (the trial is 14 days). The database, the email sender, Stripe and Auth are stubs: nothing live is called.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({ order: [] as string[] }));

vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-forwarded-for': '203.0.113.7' }),
}));
vi.mock('../auth/throttle', () => ({
  clientIp: (h: Headers) => h.get('x-forwarded-for'),
  throttleKey: (scope: string, value: string) => `key(${scope}:${value})`,
}));
vi.mock('../auth/admin-auth', () => ({
  discardSignup: vi.fn(),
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
  signupRequest,
  signupStatusByHash,
} from '../auth/admin-auth';
import { completeSignIn } from '../auth/complete-sign-in';
import { createSessionClient } from '../auth/supabase-server';
import { stubStripeBilling, TRIAL_DAYS } from '../billing/stripe';
import { sendEmail } from '../email';
import { reportError } from '../errors/report';
import { finishSignUp, requestSignUp, signUpOpen } from './signup';
import { isSignupToken, newSignupToken, signupLink, signupTokenHash } from './signup-token';

const request = vi.mocked(signupRequest);
const discard = vi.mocked(discardSignup);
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
});

afterEach(() => {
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
    expect(mail.subject).toBe('Finish setting up Harbor Remodeling on EZ Draft');
    expect(mail.link.label).toBe('Finish signing up');
    expect(mail.idempotencyKey).toBe('signup-signup-1');
    // The link carries the token whose hash was stored, and nothing else was stored.
    const token = mail.link.url.split('/sign-up/')[1];
    expect(isSignupToken(token)).toBe(true);
    expect(signupTokenHash(token)).toBe(written.tokenHash);
    expect(JSON.stringify(written)).not.toContain(token);
  });

  it('answers the same for a known email and for an open sign-up, and sends no second email', async () => {
    billingOn();
    for (const status of ['unavailable', 'open_exists'] as const) {
      request.mockResolvedValue({ status });
      expect(await requestSignUp(FORM), status).toEqual({ status: 'sent' });
    }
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
