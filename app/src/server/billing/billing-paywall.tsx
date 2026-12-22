// EZD-1711 (Q-0795; wording rows in vault/build/assumptions/EZD-1711.md): the paywall for the office layout, with its
// English text resolved on the server (office screens are English only, Q-0121). EZD-2212: moved unchanged out of
// billing-text.tsx, so the editor layout's import of the banner does not bring the paywall's client parts.
import 'server-only';
import { Paywall } from '../../components/billing/Paywall';
import { SignOutButton } from '../../components/auth/SignOutButton';
import { MessagesProvider } from '../../lib/messages';
import type { MessageKey } from '../messages/catalog';
import { can, getPermissionContext } from '../permissions';
import { officeT } from './billing-text';

/** The paywall; "Pay now" only with the Company settings switch (Settled "Who manages billing"). */
export async function BillingPaywall() {
  let canPay = false;
  try {
    canPay = can(await getPermissionContext(), 'settings_company');
  } catch {
    canPay = false;
  }
  const t = officeT();
  const signOutKey: MessageKey = 'common.sign_in.sign_out';
  return (
    <Paywall
      title={t('office.billing.paywall_title')}
      body={t('office.billing.paywall_body')}
      payNow={
        canPay
          ? { label: t('office.billing.pay_now'), errorText: t('error.billing_unavailable') }
          : null
      }
      askOwner={t('office.billing.ask_owner')}
      signOut={
        <MessagesProvider language="en" messages={{ [signOutKey]: t(signOutKey) }}>
          <SignOutButton />
        </MessagesProvider>
      }
    />
  );
}
