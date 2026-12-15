// EZD-007f Step 6 (vault/plans/EZD-007f.md section 3; Q-0047; Q-0039 (c)): the sign-in page. Public
// (EZD-007d PUBLIC_PATHS); a signed-in visitor goes to /. Language is the device's choice (getSignInLanguage).
// EZD-342 (vault/plans/EZD-342.md; Q-0600): the email cookie is read through request-cookies.ts.
// EZD-1977 (audit 2026-11-24 F2 / U4): ?next= is the asked-for page (checked by returnPath); a signed-in
// visitor goes there, and the form carries it to the sign-in actions. Anything else means Projects.
// EZD-2108 (audit 2026-12-11 X15; Q-0814): the page sends only the messages it shows (signed-out-messages.ts).
// EZD-2107: the page has a script policy; the security check's script tag carries the request's nonce.
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { LanguageSwitch } from '../../components/auth/LanguageSwitch';
import styles from '../../components/auth/auth.module.css';
import { Disclaimer } from '../../components/disclaimer/Disclaimer';
import { SIGN_IN_EMAIL_COOKIE } from '../../lib/auth/cookie-names';
import { MessagesProvider } from '../../lib/messages';
import { NONCE_HEADER } from '../../lib/script-policy';
import { DEV_CAPTCHA_HEADER, captchaConfig } from '../../server/auth/captcha-config';
import { readAppCookie } from '../../server/auth/request-cookies';
import { returnPath } from '../../server/auth/return-path';
import { getSession } from '../../server/auth/session';
import { getSignInLanguage } from '../../server/auth/sign-in-language';
import { getT } from '../../server/messages/get-t';
import { signedOutMessages } from '../../server/messages/signed-out-messages';
import { SignInForm } from './SignInForm';

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { e, next: nextParam } = await searchParams;
  const next = returnPath(nextParam);
  if (await getSession()) redirect(next ?? '/');
  const language = await getSignInLanguage();
  const initialEmail = (await readAppCookie(SIGN_IN_EMAIL_COOKIE)) || null;
  const t = getT('sign_in', language);
  // EZD-034 Step 6: the security check, only when the site key is set (read per request).
  const asked = await headers();
  const base = captchaConfig(process.env, asked.get(DEV_CAPTCHA_HEADER));
  const nonce = asked.get(NONCE_HEADER) ?? undefined;

  return (
    <main className={styles.canvas}>
      <MessagesProvider language={language} messages={signedOutMessages('sign_in', language)}>
        <div className={styles.card} data-testid="sign-in-card">
          <LanguageSwitch language={language} />
          <SignInForm
            initialEmail={initialEmail}
            next={next}
            initialError={e === 'no_access' ? 'no_access' : null}
            captcha={base && { ...base, language, nonce }}
          />
          <p className={styles.termsRow}>
            <a className={styles.link} href="/terms" data-testid="sign-in-terms-link">
              {t('common.terms.title')}
            </a>
          </p>
        </div>
        <Disclaimer placement="page" />
      </MessagesProvider>
    </main>
  );
}
