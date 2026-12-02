'use client';
// EZD-1713 (AC-EZD-1713-1; Settled "Sign-up against the invite-only hook"): the company is made only when Finish
// signing up is pressed, never on GET (mail scanners would use the link). Next's redirect after it is rethrown,
// never caught.
import { useActionState } from 'react';
import Link from 'next/link';
import { unstable_rethrow } from 'next/navigation';
import { useT } from '../../lib/messages';
import { finishSignUpAction } from '../../server/onboarding/actions';
import auth from '../auth/auth.module.css';

type FinishError = 'signup_invalid' | 'unavailable';

async function run(_prev: FinishError | null, formData: FormData): Promise<FinishError | null> {
  try {
    return (await finishSignUpAction(formData)).error;
  } catch (error) {
    unstable_rethrow(error);
    return 'unavailable';
  }
}

export function FinishSignUpForm({ token }: { token: string }) {
  const t = useT();
  const [error, action, pending] = useActionState(run, null);

  return (
    <form action={action} className={auth.form}>
      <input type="hidden" name="token" value={token} />
      {error ? (
        <p className={auth.error} role="alert" data-testid="sign-up-finish-error">
          {t(error === 'signup_invalid' ? 'office.signup.expired' : 'office.signup.failed')}
        </p>
      ) : (
        <p data-testid="sign-up-finish-intro">{t('office.signup.finish_intro')}</p>
      )}
      {error === 'signup_invalid' ? (
        <Link className={auth.link} href="/sign-up" data-testid="sign-up-again">
          {t('office.signup.again')}
        </Link>
      ) : (
        <button type="submit" className={auth.primary} disabled={pending} data-testid="sign-up-finish">
          {t('office.signup.finish')}
        </button>
      )}
    </form>
  );
}
