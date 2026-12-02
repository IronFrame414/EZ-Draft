// EZD-1713 (AC-EZD-1713-1; Q-0790; vault/build/assumptions/EZD-1713.md Settled "Onboarding steps"): the page a
// new company's owner lands on after the first sign-in. It opens at the company's first unfinished step, so an
// owner who leaves part way resumes there. A company with no step left (every company that finished, and every
// company that never had onboarding), a member without the Company settings switch, and a failed load all go to
// Projects. The permissions, the step and the company do not depend on each other, so the three reads start
// together (CLAUDE.md rule 11).
import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import type { ReactElement } from 'react';
import { Disclaimer } from '../../../components/disclaimer/Disclaimer';
import { OnboardingSteps } from '../../../components/onboarding/OnboardingSteps';
import styles from '../../../components/onboarding/Onboarding.module.css';
import { StateHost } from '../../../components/states/StateHost';
import { MessagesProvider } from '../../../lib/messages';
import { requireSession } from '../../../server/auth/session';
import { createSessionClient } from '../../../server/auth/supabase-server';
import { loadCompany } from '../../../server/company/company';
import { reportError } from '../../../server/errors/report';
import { onboardingMessages } from '../../../server/onboarding/messages';
import { loadOnboardingStep } from '../../../server/onboarding/onboarding';
import { can } from '../../../server/permissions';
import { settingsPermissionContext } from '../../../server/settings/shell-data';

export default async function OnboardingPage(): Promise<ReactElement> {
  await connection();
  await requireSession();
  const client = createSessionClient();
  const [ctxRead, stepRead, companyRead] = await Promise.allSettled([
    settingsPermissionContext(),
    loadOnboardingStep(client),
    loadCompany(client),
  ]);
  const ctx = ctxRead.status === 'fulfilled' ? ctxRead.value : 'failed';
  const step = stepRead.status === 'fulfilled' ? stepRead.value : null;
  const company = companyRead.status === 'fulfilled' ? companyRead.value : null;
  if (stepRead.status === 'rejected' || (step !== null && company === null)) {
    // Code only, never the caught message (ARCH Errors and logging: nothing fails silently).
    await reportError(new Error('onboarding_load_failed'), {
      source: 'function',
      location: 'onboarding.page',
    });
  }
  if (ctx === 'failed' || ctx === null || !can(ctx, 'settings_company') || step === null || company === null) {
    redirect('/');
  }
  return (
    <MessagesProvider language="en" messages={onboardingMessages('onboarding')}>
      <StateHost>
        <main className={styles.page}>
          <OnboardingSteps step={step} company={company} canInvite={can(ctx, 'settings_users')} />
          <div className={styles.footer}>
            <Disclaimer placement="page" />
          </div>
        </main>
      </StateHost>
    </MessagesProvider>
  );
}
