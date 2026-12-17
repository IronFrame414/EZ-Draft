'use client';
// EZD-1713 (AC-EZD-1713-1; Q-0790: no board, built in the style of the sign-in card; vault/build/assumptions/
// EZD-1713.md Settled "Sign-up against the invite-only hook", "Terms", wording row): the public sign-up form.
// Company name, your name, work email and the Terms of service tick, which is required. After Create account the
// card says to check the email; it says the same for an email that is already known.
// EZD-2103 (AC-EZD-2103-1; Q-0175): the same Turnstile security check as sign-in, above Create account. The button
// waits for its token, the token goes with the form, and the box is reset after each answer (tokens are single-use).
import { useActionState, useState } from 'react';
import { useT } from '../../lib/messages';
import { signUp, type SignUpState } from '../../server/onboarding/actions';
import type { SignupField } from '../../server/onboarding/signup-input';
import type { MessageKey } from '../../server/messages/catalog';
import auth from '../auth/auth.module.css';
import { Captcha, type CaptchaSetup } from '../auth/Captcha';
import styles from './Onboarding.module.css';

type Typed = { companyName: string; personName: string; email: string };
type State = { result: SignUpState | null; typed: Typed; attempt: number };

const FIELD_ERRORS: Record<SignupField, MessageKey> = {
  companyName: 'office.signup.company_name_required',
  personName: 'office.signup.person_name_required',
  email: 'office.signup.email_invalid',
  terms: 'office.signup.terms_required',
};

const ANSWER_ERRORS = {
  throttled: 'office.signup.throttled',
  // EZD-2165: the address's daily limit or the site's daily cap; no email was sent.
  email_limit: 'error.signup_email_limit',
  unavailable: 'office.signup.unavailable',
  // The sign-in page's security-check answer.
  captcha_failed: 'error.captcha_failed',
} as const satisfies Record<string, MessageKey>;

const text = (formData: FormData, name: string): string => {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
};

async function run(prev: State, formData: FormData): Promise<State> {
  const attempt = prev.attempt + 1;
  const typed: Typed = {
    companyName: text(formData, 'companyName'),
    personName: text(formData, 'personName'),
    email: text(formData, 'email'),
  };
  try {
    return { result: await signUp(formData), typed, attempt };
  } catch {
    return { result: { status: 'unavailable' }, typed, attempt };
  }
}

export function SignUpForm({ captcha }: { captcha: CaptchaSetup | null }) {
  const t = useT();
  const [token, setToken] = useState<string | null>(null);
  const [state, action, pending] = useActionState(run, {
    result: null,
    typed: { companyName: '', personName: '', email: '' },
    attempt: 0,
  });
  const result = state.result;

  if (result?.status === 'sent') {
    return (
      <p className={auth.text} role="status" data-testid="sign-up-sent">
        {t('office.signup.sent')}
      </p>
    );
  }
  if (result?.status === 'closed') {
    return (
      <p className={auth.text} data-testid="sign-up-closed">
        {t('office.signup.closed')}
      </p>
    );
  }

  const invalid: readonly SignupField[] = result?.status === 'invalid' ? result.fields : [];
  const fieldError = (field: SignupField) =>
    invalid.includes(field) ? (
      <p className={auth.error} role="alert" data-testid="sign-up-field-error" data-field={field}>
        {t(FIELD_ERRORS[field])}
      </p>
    ) : null;

  return (
    <form action={action} className={auth.form} data-testid="sign-up-form" noValidate>
      {result?.status === 'throttled' ||
      result?.status === 'email_limit' ||
      result?.status === 'unavailable' ||
      result?.status === 'captcha_failed' ? (
        <p className={auth.error} role="alert" data-testid="sign-up-error">
          {t(ANSWER_ERRORS[result.status])}
        </p>
      ) : null}
      <label className={auth.label} htmlFor="sign-up-company">
        {t('office.signup.company_name')}
      </label>
      <input
        id="sign-up-company"
        className={auth.input}
        name="companyName"
        autoComplete="organization"
        maxLength={100}
        required
        defaultValue={state.typed.companyName}
        data-testid="sign-up-company"
      />
      {fieldError('companyName')}
      <label className={auth.label} htmlFor="sign-up-name">
        {t('office.signup.person_name')}
      </label>
      <input
        id="sign-up-name"
        className={auth.input}
        name="personName"
        autoComplete="name"
        maxLength={100}
        required
        defaultValue={state.typed.personName}
        data-testid="sign-up-name"
      />
      {fieldError('personName')}
      <label className={auth.label} htmlFor="sign-up-email">
        {t('office.signup.email')}
      </label>
      <input
        id="sign-up-email"
        className={auth.input}
        type="email"
        name="email"
        autoComplete="email"
        inputMode="email"
        maxLength={320}
        required
        defaultValue={state.typed.email}
        data-testid="sign-up-email"
      />
      {fieldError('email')}
      <label className={styles.terms} htmlFor="sign-up-terms">
        <input id="sign-up-terms" type="checkbox" name="terms" required data-testid="sign-up-terms" />
        <span>
          {t('office.signup.terms_agree')}{' '}
          <a className={auth.link} href="/terms" target="_blank" rel="noopener" data-testid="sign-up-terms-link">
            {t('office.signup.terms_link')}
          </a>
        </span>
      </label>
      {fieldError('terms')}
      {captcha !== null && <Captcha {...captcha} resetKey={state.attempt} onToken={setToken} />}
      {token !== null && <input type="hidden" name="captcha_token" value={token} />}
      <button
        type="submit"
        className={auth.primary}
        disabled={pending || (captcha !== null && token === null)}
        data-testid="sign-up-submit"
      >
        {t('office.signup.submit')}
      </button>
    </form>
  );
}
