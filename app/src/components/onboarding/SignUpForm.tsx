'use client';
// EZD-1713 (AC-EZD-1713-1; Q-0790: no board, built in the style of the sign-in card; vault/build/assumptions/
// EZD-1713.md Settled "Sign-up against the invite-only hook", "Terms", wording row): the public sign-up form.
// Company name, your name, work email and the Terms of service tick, which is required. After Create account the
// card says to check the email; it says the same for an email that is already known.
import { useActionState } from 'react';
import { useT } from '../../lib/messages';
import { signUp, type SignUpState } from '../../server/onboarding/actions';
import type { SignupField } from '../../server/onboarding/signup-input';
import type { MessageKey } from '../../server/messages/catalog';
import auth from '../auth/auth.module.css';
import styles from './Onboarding.module.css';

type Typed = { companyName: string; personName: string; email: string };
type State = { result: SignUpState | null; typed: Typed };

const FIELD_ERRORS: Record<SignupField, MessageKey> = {
  companyName: 'office.signup.company_name_required',
  personName: 'office.signup.person_name_required',
  email: 'office.signup.email_invalid',
  terms: 'office.signup.terms_required',
};

const text = (formData: FormData, name: string): string => {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
};

async function run(_prev: State, formData: FormData): Promise<State> {
  const typed: Typed = {
    companyName: text(formData, 'companyName'),
    personName: text(formData, 'personName'),
    email: text(formData, 'email'),
  };
  try {
    return { result: await signUp(formData), typed };
  } catch {
    return { result: { status: 'unavailable' }, typed };
  }
}

export function SignUpForm() {
  const t = useT();
  const [state, action, pending] = useActionState(run, {
    result: null,
    typed: { companyName: '', personName: '', email: '' },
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
      {result?.status === 'throttled' || result?.status === 'unavailable' ? (
        <p className={auth.error} role="alert" data-testid="sign-up-error">
          {t(result.status === 'throttled' ? 'office.signup.throttled' : 'office.signup.unavailable')}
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
      <button type="submit" className={auth.primary} disabled={pending} data-testid="sign-up-submit">
        {t('office.signup.submit')}
      </button>
    </form>
  );
}
