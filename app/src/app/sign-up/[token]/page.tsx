// EZD-1713 (AC-EZD-1713-1; vault/build/assumptions/EZD-1713.md Settled "Sign-up against the invite-only hook",
// "Abuse limits"): the page the sign-up email's link opens. GET only reads whether the link still works
// (signup_status, nothing changes), so an email scanner that opens the link makes no company; the Finish signing
// up button posts finishSignUpAction. Signed out, English only. Referrer-Policy: no-referrer comes from
// app/next.config.ts headers(), as /invite.
import Link from 'next/link';
import styles from '../../../components/auth/auth.module.css';
import { Disclaimer } from '../../../components/disclaimer/Disclaimer';
import { FinishSignUpForm } from '../../../components/onboarding/FinishSignUpForm';
import { MessagesProvider } from '../../../lib/messages';
import { signupStatusByHash, type SignupStatus } from '../../../server/auth/admin-auth';
import { getT } from '../../../server/messages/get-t';
import { onboardingMessages } from '../../../server/onboarding/messages';
import { signUpOpen } from '../../../server/onboarding/signup';
import { isSignupToken, signupTokenHash } from '../../../server/onboarding/signup-token';

export const dynamic = 'force-dynamic';

export default async function FinishSignUpPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = getT('office', 'en');
  const status: SignupStatus =
    signUpOpen() && isSignupToken(token)
      ? await signupStatusByHash(signupTokenHash(token))
      : { live: false };

  return (
    <main className={styles.canvas}>
      <MessagesProvider language="en" messages={onboardingMessages('sign_up_finish')}>
        <div className={styles.card} data-testid="sign-up-card">
          {status.live ? (
            <>
              <h1 className={styles.title} data-testid="sign-up-finish-title">
                {t('office.signup.finish_title', { company: status.companyName })}
              </h1>
              <FinishSignUpForm token={token} />
            </>
          ) : (
            <>
              <h1 className={styles.title} data-testid="sign-up-finish-title">
                {t('office.signup.title')}
              </h1>
              <div className={styles.form}>
                <p className={styles.error} role="alert" data-testid="sign-up-expired">
                  {t('office.signup.expired')}
                </p>
                <Link className={styles.link} href="/sign-up" data-testid="sign-up-again">
                  {t('office.signup.again')}
                </Link>
              </div>
            </>
          )}
        </div>
        <Disclaimer placement="page" />
      </MessagesProvider>
    </main>
  );
}
