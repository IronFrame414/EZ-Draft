// EZD-1713 (AC-EZD-1713-1; Q-0220; Q-0790; vault/build/assumptions/EZD-1713.md Settled "Sign-up against the
// invite-only hook", "Abuse limits"): the public sign-up page (PUBLIC_PATHS). Open only when billing is
// configured; otherwise it says sign-up isn't open yet. English only (Q-0121: an office screen).
// EZD-2107: the page has a script policy; the security check's script tag carries the request's nonce.
import { headers } from 'next/headers';
import styles from '../../components/auth/auth.module.css';
import { Disclaimer } from '../../components/disclaimer/Disclaimer';
import { SignUpForm } from '../../components/onboarding/SignUpForm';
import { MessagesProvider } from '../../lib/messages';
import { NONCE_HEADER } from '../../lib/script-policy';
import { DEV_CAPTCHA_HEADER, captchaConfig } from '../../server/auth/captcha-config';
import { getT } from '../../server/messages/get-t';
import { onboardingMessages } from '../../server/onboarding/messages';
import { signUpOpen } from '../../server/onboarding/signup';

export const dynamic = 'force-dynamic';

export default async function SignUpPage() {
  const t = getT('office', 'en');
  // EZD-2103: the same security check as sign-in, shown when the site key is set (read per request).
  const asked = await headers();
  const captcha = captchaConfig(process.env, asked.get(DEV_CAPTCHA_HEADER));
  const nonce = asked.get(NONCE_HEADER) ?? undefined;
  return (
    <main className={styles.canvas}>
      <MessagesProvider language="en" messages={onboardingMessages('sign_up')}>
        <div className={styles.card} data-testid="sign-up-card">
          <h1 className={styles.title} data-testid="sign-up-title">
            {t('office.signup.title')}
          </h1>
          {signUpOpen() ? (
            <SignUpForm captcha={captcha && { ...captcha, language: 'en', nonce }} />
          ) : (
            <p className={styles.text} data-testid="sign-up-closed">
              {t('office.signup.closed')}
            </p>
          )}
          <p className={styles.termsRow}>
            <a className={styles.link} href="/sign-in" data-testid="sign-up-to-sign-in">
              {t('office.signup.to_sign_in')}
            </a>
          </p>
        </div>
        <Disclaimer placement="page" />
      </MessagesProvider>
    </main>
  );
}
