// EZD-1713 (AC-EZD-1713-1; Q-0220; Q-0237; vault/build/assumptions/EZD-1713.md Settled "Sign-up against the
// invite-only hook", "Abuse limits", "Terms"): a new company's sign-up, in two steps.
//
// requestSignUp: the public form. Sign-up is open only when billing is configured (signUpOpen). The fields are
// checked, a company_signup row is written (signup_request: 3 an hour per address, 1 open sign-up per email, the
// link lasts 24 hours) and the link is emailed through sendEmail (EZD-008a). The answer is 'sent' whether or not
// a row was written, so the form never says whether an email is already known; only the per-address limit and a
// failure answer differently. A row whose email could not be sent is removed (signup_discard), so a retry sends
// a new link. No company exists yet.
//
// EZD-2104 (audit 2026-12-11 X11; AC-EZD-2104-1): only a new email goes on to send an email, so a known one would
// answer sooner. Once the form is open and valid, every answer waits for the minimum time requestSignIn uses
// (answerAfter, SIGN_IN_MIN_ANSWER_MS); only the per-address limit answers at once, and it is counted the same
// for every email.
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
import {
  discardSignup,
  finishCompanySignup,
  magicLinkTokenHash,
  signupRequest,
  signupStatusByHash,
} from '../auth/admin-auth';
import { completeSignIn } from '../auth/complete-sign-in';
import { answerAfter, SIGN_IN_MIN_ANSWER_MS } from '../auth/min-answer-time';
import { createSessionClient } from '../auth/supabase-server';
import { clientIp, throttleKey } from '../auth/throttle';
import { billingConfig, type BillingEnv } from '../billing/config';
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

/** Sign-up is open only when billing is configured; live billing also needs the base price (the trial's plan). */
export function signUpOpen(env: BillingEnv = process.env): boolean {
  const config = billingConfig(env);
  if (config === null) return false;
  return config.mode === 'stub' || config.basePriceId !== null;
}

export type SignUpRequestResult =
  | { status: 'sent' }
  | { status: 'invalid'; fields: SignupField[] }
  | { status: 'closed' | 'throttled' | 'unavailable' };

export async function requestSignUp(raw: {
  companyName: unknown;
  personName: unknown;
  email: unknown;
  terms: unknown;
}): Promise<SignUpRequestResult> {
  if (!signUpOpen()) return { status: 'closed' };
  const parsed = parseSignupInput(raw);
  if (!parsed.ok) return { status: 'invalid', fields: parsed.fields };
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
    // An email that can already sign in, or one whose link still works: no second email, the same answer.
    if (result.status !== 'created') return { status: 'sent' };
    signupId = result.signupId;
  } catch {
    await report('signup_request_failed');
    return { status: 'unavailable' };
  }

  const t = getT('office', 'en');
  try {
    const sent = await sendEmail({
      to: email,
      sentBy: null,
      subject: toSubjectLine(t('office.signup.email_subject', { company: companyName })),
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

// The link was not emailed, so its row is taken back: left open, it would answer every retry for 24 hours with
// "check your email" and send nothing. With the row gone a retry writes a new one and sends a new link.
async function unsent(signupId: string): Promise<SignUpRequestResult> {
  try {
    await discardSignup(signupId);
  } catch {
    await report('signup_discard_failed');
  }
  return { status: 'unavailable' };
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
