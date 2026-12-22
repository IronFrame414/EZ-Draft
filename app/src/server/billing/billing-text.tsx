// EZD-1711 (Q-0795; wording rows in vault/build/assumptions/EZD-1711.md): the billing banner and the paywall for the
// office and editor layouts, with their English text resolved on the server (office screens are English only,
// Q-0121), so a page sends no extra messages (CLAUDE.md rule 11).
// EZD-2212 (CLAUDE.md rule 11; e2e/ezd-2080-editor-room.spec.ts R1): the paywall is in billing-paywall.tsx, so the
// editor layout, which never shows it (a locked company never reaches the editor), does not send its sign-out button,
// pay button and their styles with the editor page.
import 'server-only';
import { BillingBanner } from '../../components/billing/BillingBanner';
import { billingNotice, type BillingState } from '../../lib/billing/plan';
import { createT } from '../../lib/messages/t';
import type { Message } from '../../lib/messages/types';
import { catalogFor, type MessageKey } from '../messages/catalog';

export function officeT() {
  return createT('en', catalogFor('office', 'en') as Readonly<Record<MessageKey, Message>>);
}

export function BillingNotice({ state }: { state: BillingState | null }) {
  const notice = billingNotice(state);
  if (notice === null) return null;
  const t = officeT();
  if (notice.kind === 'grace') {
    return (
      <BillingBanner
        kind="grace"
        text={t('office.billing.grace', { count: notice.daysLeft })}
      />
    );
  }
  if (notice.kind === 'past_due') {
    return <BillingBanner kind="past_due" text={t('office.billing.past_due')} />;
  }
  return (
    <BillingBanner
      kind="trial"
      text={t('office.billing.trial', { count: notice.daysLeft })}
    />
  );
}

export function isLocked(state: BillingState | null): boolean {
  return state !== null && state.applies && state.mode === 'locked';
}
