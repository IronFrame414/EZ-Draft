// EZD-2165 (external security audit 2026-12-17 X16, security audit N6; AC-EZD-2165-1, -3, -4; CLAUDE.md rule 5):
// the sign-up form's answer when no more sign-up emails go out. Expected values, from the ticket: a per-address
// limit of 5 sign-up emails a day on top of the hourly 3, the site cap of 100 a day kept; when either limit is
// reached the form shows the fixed line "We can't send another sign-up email right now. Try again tomorrow." and
// sends nothing. The line must not depend on the email (audit X16), so at the site cap an email that can already
// sign in gets it too. The Spanish line is this ticket's wording row (vault/build/assumptions/EZD-2165.md).
// The database, the email sender and the security check are stubs: nothing live is called.
// AC-EZD-2165-2 and the database side of AC-EZD-2165-4 are signup-three-open.db.test.ts; AC-EZD-2165-5 ("The gate
// passes.") is the gate itself (node scripts/check.mjs), which no test can stand in for.
import { readFileSync } from 'node:fs';
import path from 'node:path';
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
vi.mock('../auth/turnstile-verify', () => ({ verifyTurnstile: vi.fn() }));
vi.mock('../email', () => ({
  sendEmail: vi.fn(),
  toSubjectLine: (s: string) => s,
}));
vi.mock('../auth/complete-sign-in', () => ({ completeSignIn: vi.fn() }));
vi.mock('../auth/supabase-server', () => ({ createSessionClient: vi.fn() }));
vi.mock('../errors/report', () => ({ reportError: vi.fn(async () => ({})) }));

import { discardSignup, signupEmailFull, signupEmailTake, signupRequest } from '../auth/admin-auth';
import { SIGN_IN_MIN_ANSWER_MS } from '../auth/min-answer-time';
import { sendEmail } from '../email';
import { reportError } from '../errors/report';
import { en } from '../messages/catalogs/en';
import { es } from '../messages/catalogs/es';
import { ONBOARDING_MESSAGES, onboardingMessages } from './messages';
import { requestSignUp, SIGNUP_EMAILS_PER_DAY, type SignUpRequestResult } from './signup';

const request = vi.mocked(signupRequest);
const discard = vi.mocked(discardSignup);
const full = vi.mocked(signupEmailFull);
const take = vi.mocked(signupEmailTake);
const send = vi.mocked(sendEmail);
const report = vi.mocked(reportError);

const FORM = {
  companyName: 'Harbor Remodeling',
  personName: 'Dana Reyes',
  email: 'Dana@Harbor.Example',
  terms: 'on',
};
const SENT = { link: '', status: 'sent', transport: 'stub', messageId: 'm1', errorCode: null } as const;

// Runs the form's request to its answer, past the minimum answer time.
async function answer(): Promise<SignUpRequestResult> {
  const pending = requestSignUp(FORM);
  await vi.advanceTimersByTimeAsync(SIGN_IN_MIN_ANSWER_MS);
  return pending;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv('STRIPE_WEBHOOK_SECRET', 'whsec_test');
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MODE', 'stub');
  vi.stubEnv('STRIPE_PRICE_BASE', '');
  vi.stubEnv('VERCEL_ENV', '');
  vi.stubEnv('VERCEL_URL', '');
  vi.stubEnv('TURNSTILE_SITE_KEY', '');
  vi.stubEnv('TURNSTILE_SECRET_KEY', '');
  take.mockResolvedValue({ allowed: true, alert: false, day: '2026-12-17' });
  full.mockResolvedValue(false);
  send.mockResolvedValue(SENT);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('EZD-2165 the daily limit per address (AC-EZD-2165-1; AC-EZD-2165-4: the daily per-address limit)', () => {
  it('the request the database refuses for the day answers email_limit: nothing sent, counted or taken back', async () => {
    request.mockResolvedValue({ status: 'daily_limit' });
    expect(await answer()).toEqual({ status: 'email_limit' });
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][0]).toMatchObject({ ipKeyHash: 'key(ip:203.0.113.7)' });
    expect(send).not.toHaveBeenCalled();
    expect(take).not.toHaveBeenCalled();
    expect(discard).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();
  });

  it('the hourly limit still answers throttled, and a request under both limits is sent its link', async () => {
    request.mockResolvedValue({ status: 'throttled' });
    expect(await answer()).toEqual({ status: 'throttled' });
    expect(send).not.toHaveBeenCalled();

    request.mockResolvedValue({ status: 'created', signupId: 'signup-1' });
    expect(await answer()).toEqual({ status: 'sent' });
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe('EZD-2165 the site cap shows the same line instead of check your email (AC-EZD-2165-1; AC-EZD-2165-4: the site cap message)', () => {
  it('the site cap is still 100 a day', () => {
    expect(SIGNUP_EMAILS_PER_DAY).toBe(100);
  });

  it('a new email at the cap answers email_limit: no email, its row taken back', async () => {
    request.mockResolvedValue({ status: 'created', signupId: 'signup-7' });
    take.mockResolvedValue({ allowed: false, alert: false, day: '2026-12-17' });
    expect(await answer()).toEqual({ status: 'email_limit' });
    expect(take.mock.calls).toEqual([[100]]);
    expect(send).not.toHaveBeenCalled();
    expect(discard.mock.calls).toEqual([['signup-7']]);
  });

  it('the request that dropped the oldest open sign-up is answered the same way at the cap', async () => {
    request.mockResolvedValue({ status: 'replaced', signupId: 'signup-8' });
    take.mockResolvedValue({ allowed: false, alert: false, day: '2026-12-17' });
    expect(await answer()).toEqual({ status: 'email_limit' });
    expect(send).not.toHaveBeenCalled();
    expect(discard.mock.calls).toEqual([['signup-8']]);
  });

  it('an email that can already sign in gets the same line at the cap, so the line never tells emails apart', async () => {
    request.mockResolvedValue({ status: 'unavailable' });
    full.mockResolvedValue(true);
    expect(await answer()).toEqual({ status: 'email_limit' });
    // Asked against the same cap, and nothing is counted or sent for it.
    expect(full.mock.calls).toEqual([[100]]);
    expect(take).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(discard).not.toHaveBeenCalled();
  });

  it('below the cap that email still gets check your email, and no email', async () => {
    request.mockResolvedValue({ status: 'unavailable' });
    full.mockResolvedValue(false);
    expect(await answer()).toEqual({ status: 'sent' });
    expect(send).not.toHaveBeenCalled();
    expect(take).not.toHaveBeenCalled();
  });

  it('a cap that cannot be read is reported by code and answered as not reached', async () => {
    request.mockResolvedValue({ status: 'unavailable' });
    full.mockRejectedValue(new Error('signup_email_full_failed'));
    expect(await answer()).toEqual({ status: 'sent' });
    expect(report.mock.calls.map(([e]) => (e as Error).message)).toEqual(['signup_email_full_failed']);
    expect(send).not.toHaveBeenCalled();
  });

  it('the limit line waits the minimum answer time, for the address limit and for the cap', async () => {
    expect(SIGN_IN_MIN_ANSWER_MS).toBe(1500);
    const cases: (() => void)[] = [
      () => request.mockResolvedValue({ status: 'daily_limit' }),
      () => {
        request.mockResolvedValue({ status: 'created', signupId: 'signup-9' });
        take.mockResolvedValue({ allowed: false, alert: false, day: '2026-12-17' });
      },
      () => {
        request.mockResolvedValue({ status: 'unavailable' });
        full.mockResolvedValue(true);
      },
    ];
    for (const [i, arrange] of cases.entries()) {
      arrange();
      let done = false;
      const pending = requestSignUp(FORM).then((result) => {
        done = true;
        return result;
      });
      await vi.advanceTimersByTimeAsync(1499);
      expect(done, `case ${i + 1} before the floor`).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(done, `case ${i + 1} at the floor`).toBe(true);
      expect(await pending, `case ${i + 1}`).toEqual({ status: 'email_limit' });
    }
  });
});

describe('EZD-2165 the line, in both catalogs and recorded as a wording row (AC-EZD-2165-3)', () => {
  it('is the decided text in English, with a Spanish line beside it', () => {
    const english: Record<string, unknown> = en;
    const spanish: Record<string, unknown> = es;
    expect(english['error.signup_email_limit']).toBe(
      "We can't send another sign-up email right now. Try again tomorrow.",
    );
    expect(spanish['error.signup_email_limit']).toBe(
      'No podemos enviar otro correo de registro en este momento. Inténtalo de nuevo mañana.',
    );
  });

  it("is recorded in the ticket's assumptions file as wording decided under Josh's 2026-12-17 delegation", () => {
    // The app folder is the working directory of the app's tests; the vault is beside it.
    const file = readFileSync(path.resolve(process.cwd(), '..', 'vault/build/assumptions/EZD-2165.md'), 'utf8');
    const rows = file.split('\n').filter((line) => line.startsWith('| EZD-2165 |'));
    const english = rows.filter((row) =>
      row.includes('"We can\'t send another sign-up email right now. Try again tomorrow."'),
    );
    expect(english).toHaveLength(1);
    expect(english[0]).toContain("Josh's 2026-12-17 delegation");
    expect(english[0]).toContain('`error.signup_email_limit`');
    const spanish = rows.filter((row) =>
      row.includes('"No podemos enviar otro correo de registro en este momento. Inténtalo de nuevo mañana."'),
    );
    expect(spanish).toHaveLength(1);
  });

  it('is sent with the sign-up form page, and not with the emailed link page', () => {
    expect(ONBOARDING_MESSAGES.sign_up).toContain('error.signup_email_limit');
    expect(Object.keys(onboardingMessages('sign_up'))).toContain('error.signup_email_limit');
    expect(Object.keys(onboardingMessages('sign_up_finish'))).not.toContain('error.signup_email_limit');
  });
});
