// EZD-1713 (AC-EZD-1713-1; Q-0220; Q-0237; vault/build/assumptions/EZD-1713.md Settled "Sign-up against the
// invite-only hook", "Abuse limits", "Terms"): a new company's sign-up, in two steps.
//
// requestSignUp: the public form. Sign-up is open only when billing is configured (signUpOpen). The fields are
// checked, a company_signup row is written (signup_request: 3 an hour and 5 a day per address, up to 3 open
// sign-ups per email (EZD-2165), the link lasts 24 hours) and the link is emailed through sendEmail (EZD-008a). The answer is 'sent' whether or not
// a row was written, so the form never says whether an email is already known; only the per-address limit and a
// failure answer differently. A row whose email could not be sent is removed (signup_discard), so a retry sends
// a new link. No company exists yet.
//
// EZD-2104 (audit 2026-12-11 X11; AC-EZD-2104-1): only a new email goes on to send an email, so a known one would
// answer sooner. Once the form is open and valid, every answer waits for the minimum time requestSignIn uses
// (answerAfter, SIGN_IN_MIN_ANSWER_MS); only the per-address limit answers at once, and it is counted the same
// for every email.
//
// EZD-2103 (audit 2026-12-11 X10; AC-EZD-2103-1..3; Q-0175; Q-0241; Q-0243; vault/build/assumptions/EZD-2103.md):
// the form could be posted by a script with anyone's address and free text that landed in the email's subject.
// - The security check: the same Turnstile box as sign-in. Its token is checked here, on the server, before
//   signup_request (signUpCaptcha, verifyTurnstile); a missing or refused token answers 'captcha_failed' and
//   nothing is written or sent. Without both Turnstile keys sign-up is closed in production; locally and in tests
//   the check is off (no key), and no test contacts Cloudflare.
// - The subject is a fixed line; the company name and every other typed text stay out of it.
// - The whole site sends at most SIGNUP_EMAILS_PER_DAY sign-up emails a UTC day (signup_email_take). At the cap
//   the row is taken back, no email goes out, the form still answers 'sent', and one alert a day is raised.
//
// EZD-2105 (audit 2026-12-11 X12; AC-EZD-2105-1, -2): a request for an email with an open sign-up replaces it
// (signup_request answers 'replaced' with the new row's id): the new names and token are stored, the old link
// stops working and a new link is sent, through the same per-address limit and daily cap as a first request. So
// nobody can hold a prospect's email by signing up with it first.
//
// EZD-2165 (audits 2026-12-17 X16, X17, N6; AC-EZD-2165-1, -2; vault/build/assumptions/EZD-2165.md): this
// replaces the two rules above where they differ.
// - One address gets 5 sign-up requests in 24 hours on top of the 3 an hour (signup_request 'daily_limit'). The
//   6th answers 'email_limit' and nothing is written or sent.
// - At the site-wide cap the form no longer says 'sent': it answers 'email_limit', and nothing is sent. So that
//   the answer never depends on the email, an email that gets no sign-up email (it can already sign in) is
//   answered 'email_limit' too while the cap is reached (signupEmailFull, which counts nothing).
// - An email keeps up to 3 open sign-ups, each with its own link; a 4th drops the oldest, and Finish on one
//   drops the others (the database functions). A request no longer kills the email's earlier link.
// - 'email_limit' waits the minimum answer time like every answer but 'throttled'.
//
// finishSignUp: Finish on the emailed link's page (POST only; the page's GET changes nothing). Order: the link is
// looked up; the Stripe customer and its 14-day trial with no card are started (keyed by the sign-up row, so a
// repeat answers the same ones); finish_company_signup makes the company, its owner, the seeds and the billing
// account in one database step; only after it commits is the session made, the same way as an accepted invite
// (an admin magic-link token for the email, verified on this request's session client). 'signed_in' lands on
// onboarding; 'created' means the company exists but the session could not be made here, and the person signs in
// on /sign-in; 'refused' means nothing changed (an unknown, used or expired link).
//
// Nothing is logged but fixed codes: never the token, the email or a name.
import { headers } from 'next/headers';
import { after } from 'next/server';
import {
  discardSignup,
  finishCompanySignup,
  magicLinkTokenHash,
  signupEmailFull,
  signupEmailTake,
  signupRequest,
  signupStatusByHash,
} from '../auth/admin-auth';
import { signUpCaptcha } from '../auth/captcha-config';
import { completeSignIn } from '../auth/complete-sign-in';
import { answerAfter, SIGN_IN_MIN_ANSWER_MS } from '../auth/min-answer-time';
import { createSessionClient } from '../auth/supabase-server';
import { clientIp, throttleKey } from '../auth/throttle';
import { verifyTurnstile } from '../auth/turnstile-verify';
import { billingConfig, stubModeRefused, type BillingEnv } from '../billing/config';
import { stripeBilling } from '../billing/stripe';
import { sendEmail, toSubjectLine } from '../email';
import { reportError } from '../errors/report';
import { getT } from '../messages/get-t';
import { parseSignupInput, type SignupField } from './signup-input';
import { isSignupToken, newSignupToken, signupLink, signupTokenHash } from './signup-token';

const LOCATION = 'onboarding.sign_up';

async function report(code: string): Promise<void> {
  await reportError(new Error(code), { source: 'function', location: LOCATION });
}

// EZD-2103: the most sign-up emails the whole site sends in one UTC day (vault/build/assumptions/EZD-2103.md).
export const SIGNUP_EMAILS_PER_DAY = 100;

type SignUpEnv = BillingEnv & Record<string, string | undefined>;

// EZD-2106 (audit 2026-12-11 X13; AC-EZD-2106-3): the production deploy names STRIPE_MODE=stub and billingConfig
// ignored it. One report per server process names the setting (reportError keeps one alert per fingerprint
// across processes). The report carries the fixed code only, never a value from the environment.
// The report is tied to the request: after() keeps the function alive until it is sent, since every caller
// answers at once in the refused case. after() throws outside a request scope (a script or a test); the report
// then starts unawaited. The mark is 'pending' while a report is scheduled or on its way, 'done' once it was
// sent, and back to 'none' when it could not be sent, so a later request tries again.
let stubRefusal: 'none' | 'pending' | 'done' = 'none';

async function sendStubRefusal(): Promise<void> {
  try {
    const result = await reportError(new Error('billing_stub_mode_refused_in_production'), {
      source: 'function',
      location: LOCATION,
    });
    // reportError never throws; with no Sentry event and no alert store, nothing was recorded anywhere.
    const lost = result.sentryEventId === null && result.alert === 'store_unavailable';
    stubRefusal = lost ? 'none' : 'done';
  } catch {
    stubRefusal = 'none';
  }
}

/** Sends the report now and waits for it. Nothing when it is not refused, already sent or on its way. */
export async function reportStubModeRefused(env: SignUpEnv = process.env): Promise<void> {
  if (stubRefusal !== 'none' || !stubModeRefused(env)) return;
  stubRefusal = 'pending';
  await sendStubRefusal();
}

function scheduleStubRefusalReport(env: SignUpEnv): void {
  if (stubRefusal !== 'none' || !stubModeRefused(env)) return;
  stubRefusal = 'pending';
  try {
    after(sendStubRefusal);
  } catch {
    void sendStubRefusal();
  }
}

/**
 * Sign-up is open only when billing is configured; live billing also needs the base price (the trial's plan).
 * EZD-2103: and only when the security check can run (never open in production without both Turnstile keys).
 * EZD-2106: never on the test stub in production (billingConfig); the refused setting is reported once.
 */
export function signUpOpen(env: SignUpEnv = process.env): boolean {
  scheduleStubRefusalReport(env);
  const config = billingConfig(env);
  if (config === null) return false;
  if (config.mode !== 'stub' && config.basePriceId === null) return false;
  return signUpCaptcha(env).mode !== 'closed';
}

export type SignUpRequestResult =
  | { status: 'sent' }
  | { status: 'invalid'; fields: SignupField[] }
  | { status: 'closed' | 'throttled' | 'email_limit' | 'unavailable' | 'captcha_failed' };

export async function requestSignUp(raw: {
  companyName: unknown;
  personName: unknown;
  email: unknown;
  terms: unknown;
  captchaToken?: unknown;
}): Promise<SignUpRequestResult> {
  if (!signUpOpen()) return { status: 'closed' };
  const parsed = parseSignupInput(raw);
  if (!parsed.ok) return { status: 'invalid', fields: parsed.fields };

  // EZD-2103: the security check, before anything is written. It answers at once: the answer does not depend on
  // the email.
  const captcha = signUpCaptcha(process.env);
  if (captcha.mode === 'closed') return { status: 'closed' };
  if (captcha.mode === 'on') {
    const checked = await verifyTurnstile({
      secret: captcha.secret,
      token: typeof raw.captchaToken === 'string' ? raw.captchaToken : null,
      ip: clientIp(await headers(), process.env),
    });
    if (checked === 'failed') return { status: 'captcha_failed' };
    if (checked !== 'ok') {
      await report('signup_captcha_unavailable');
      return { status: 'unavailable' };
    }
  }
  return answerAfter(
    SIGN_IN_MIN_ANSWER_MS,
    () => requestSignUpFor(parsed.value),
    (result) => result.status === 'throttled',
  );
}

async function requestSignUpFor(value: {
  companyName: string;
  personName: string;
  email: string;
}): Promise<SignUpRequestResult> {
  const { companyName, personName, email } = value;

  const token = newSignupToken();
  let signupId: string;
  try {
    const ip = clientIp(await headers(), process.env);
    const result = await signupRequest({
      email,
      companyName,
      personName,
      tokenHash: signupTokenHash(token),
      ipKeyHash: ip === null ? null : throttleKey('ip', ip),
    });
    if (result.status === 'throttled') return { status: 'throttled' };
    // EZD-2165: the address's 5 a day are used up.
    if (result.status === 'daily_limit') return { status: 'email_limit' };
    // An email that can already sign in: no email, the same answer as a new email gets. EZD-2165: at the site
    // cap that answer is 'email_limit', so the cap line never tells a known email from a new one.
    if (result.status !== 'created' && result.status !== 'replaced') {
      return { status: (await capReached()) ? 'email_limit' : 'sent' };
    }
    // 'created', or 'replaced' (EZD-2165: the oldest of the email's three open sign-ups was dropped): a new row
    // with a new id, so its email is never taken for a repeat of another one.
    signupId = result.signupId;
  } catch {
    await report('signup_request_failed');
    return { status: 'unavailable' };
  }

  // EZD-2103: the site-wide daily cap. At the cap the row is taken back and no email goes out. EZD-2165: the
  // form then says so with its fixed line ('email_limit') instead of 'sent'.
  try {
    const take = await signupEmailTake(SIGNUP_EMAILS_PER_DAY);
    if (!take.allowed) {
      await takeBack(signupId);
      // One alert a day: the day is part of the place, so each day's alert is a new one for the owner.
      if (take.alert) {
        await reportError(new Error('signup_email_daily_cap_reached'), {
          source: 'function',
          location: [LOCATION, 'daily_cap', take.day].join('.'),
        });
      }
      return { status: 'email_limit' };
    }
  } catch {
    await report('signup_email_take_failed');
    return await unsent(signupId);
  }

  const t = getT('office', 'en');
  try {
    const sent = await sendEmail({
      to: email,
      sentBy: null,
      subject: toSubjectLine(t('office.signup.email_subject')),
      paragraphs: [t('office.signup.email_intro'), t('office.signup.email_expiry')],
      link: { url: signupLink(token), label: t('office.signup.email_link') },
      lang: 'en',
      idempotencyKey: `signup-${signupId}`,
    });
    // sendEmail reports a failed send itself.
    if (sent.status !== 'sent') return await unsent(signupId);
  } catch {
    await report('signup_email_failed');
    return await unsent(signupId);
  }
  return { status: 'sent' };
}

// EZD-2165: whether the site cap is reached, for a request that sends no email. A read that fails is reported
// and taken as not reached (the answer a known email got before).
async function capReached(): Promise<boolean> {
  try {
    return (await signupEmailFull(SIGNUP_EMAILS_PER_DAY)) === true;
  } catch {
    await report('signup_email_full_failed');
    return false;
  }
}

// The link was not emailed, so its row is taken back: left open, it would answer every retry for 24 hours with
// "check your email" and send nothing. With the row gone a retry writes a new one and sends a new link.
async function unsent(signupId: string): Promise<SignUpRequestResult> {
  await takeBack(signupId);
  return { status: 'unavailable' };
}

async function takeBack(signupId: string): Promise<void> {
  try {
    await discardSignup(signupId);
  } catch {
    await report('signup_discard_failed');
  }
}

export type FinishSignUpResult = 'signed_in' | 'created' | 'refused';

export async function finishSignUp(token: string): Promise<FinishSignUpResult> {
  if (!isSignupToken(token)) return 'refused';
  const config = billingConfig();
  if (config === null || !signUpOpen()) return 'refused';
  const tokenHash = signupTokenHash(token);

  const status = await signupStatusByHash(tokenHash);
  if (!status.live) return 'refused';

  const trial = await stripeBilling(config).startTrial({
    company: status.companyName,
    email: status.email,
    key: status.signupId,
  });
  const made = await finishCompanySignup({
    tokenHash,
    customer: trial.customer,
    subscription: trial.subscription,
    trialEndsAt: trial.trialEndsAt.toISOString(),
  });
  if (made.status === 'refused') return 'refused';

  // The company is committed. A session that cannot be made here is not a failed sign-up: the person signs in
  // on /sign-in, which now lets the email in.
  try {
    const client = createSessionClient();
    const link = await magicLinkTokenHash(made.email);
    const { error } = await client.auth.verifyOtp({ token_hash: link.tokenHash, type: link.type });
    if (error) {
      await client.auth.signOut({ scope: 'local' });
      throw new Error('signup_session_failed');
    }
    if ((await completeSignIn(client)) !== 'ok') throw new Error('signup_session_failed');
    return 'signed_in';
  } catch {
    await report('signup_session_failed');
    return 'created';
  }
}
