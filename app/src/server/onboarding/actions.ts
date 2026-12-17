'use server';
// EZD-1713 (AC-EZD-1713-1; vault/build/assumptions/EZD-1713.md Settled "Sign-up against the invite-only hook"): the
// two signed-out Server Actions of sign-up. They return codes, never text. Nothing is logged but fixed codes.
import { redirect } from 'next/navigation';
import { reportError } from '../errors/report';
import { finishSignUp, requestSignUp, type FinishSignUpResult } from './signup';
import type { SignupField } from './signup-input';

export type SignUpState =
  | { status: 'sent' }
  | { status: 'invalid'; fields: SignupField[] }
  | { status: 'closed' | 'throttled' | 'email_limit' | 'unavailable' | 'captcha_failed' };

// The public sign-up form. 'sent' also for an email that is already known (the form never says which).
// EZD-2165: 'email_limit' when the address's daily limit or the site's daily cap is reached; nothing was sent.
export async function signUp(formData: FormData): Promise<SignUpState> {
  return requestSignUp({
    companyName: formData.get('companyName'),
    personName: formData.get('personName'),
    email: formData.get('email'),
    terms: formData.get('terms'),
    // EZD-2103: the security check's token (the same field name as sign-in).
    captchaToken: formData.get('captcha_token'),
  });
}

// Finish on the /sign-up/<token> page. Only this POST makes the company; the page's GET never does, so an email
// scanner cannot. 'signup_invalid' for an unknown, used or expired link; 'unavailable' when billing or the
// database failed (nothing was made, and the link still works).
export async function finishSignUpAction(formData: FormData): Promise<{
  error: 'signup_invalid' | 'unavailable';
}> {
  const field = formData.get('token');
  const token = typeof field === 'string' ? field : '';
  let result: FinishSignUpResult;
  try {
    result = await finishSignUp(token);
  } catch {
    await reportError(new Error('signup_finish_failed'), {
      source: 'function',
      location: 'onboarding.sign_up',
    });
    return { error: 'unavailable' };
  }
  if (result === 'refused') return { error: 'signup_invalid' };
  redirect(result === 'signed_in' ? '/onboarding' : '/sign-in');
}
