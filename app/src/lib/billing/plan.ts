// EZD-1711 (Q-0237; vault/build/assumptions/EZD-1711.md Settled "Prices and provider"): the plan amounts the app
// shows. Stripe charges the price ids Josh sets in the environment; these constants only label them.
export const PLAN = {
  /** Dollars a month per company (Q-0237). */
  monthlyDollars: 50,
  /** Office users included in the monthly price (Q-0237). */
  includedOfficeUsers: 5,
  /** Dollars a month for each office user past the included ones (Q-0237). */
  extraOfficeUserDollars: 10,
  /** Days of free trial, no card (Q-0237). */
  trialDays: 14,
  /** Days of view and export after a company stops paying (Q-0795). */
  graceDays: 14,
} as const;

export type BillingMode = 'full' | 'grace' | 'locked';

export type BillingStatus =
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'unpaid'
  | 'canceled'
  | 'paused'
  | 'incomplete'
  | 'incomplete_expired';

/** The signed-in company's billing state (public.billing_gate). `applies` false: exempt or never billed. */
export type BillingState =
  | { applies: false; mode: 'full' }
  | {
      applies: true;
      mode: BillingMode;
      status: BillingStatus;
      daysLeft: number | null;
      trialEndsAt: string | null;
      currentPeriodEnd: string | null;
      hasSubscription: boolean;
    };

/** What the banner says, if anything (Q-0795; Settled wording rows). */
export type BillingNotice =
  | { kind: 'grace'; daysLeft: number }
  | { kind: 'past_due' }
  | { kind: 'trial'; daysLeft: number }
  | null;

export function billingNotice(state: BillingState | null): BillingNotice {
  if (state === null || !state.applies) return null;
  if (state.mode === 'grace') return { kind: 'grace', daysLeft: state.daysLeft ?? 1 };
  if (state.mode !== 'full') return null;
  if (state.status === 'past_due' || state.status === 'incomplete') return { kind: 'past_due' };
  if (state.status === 'trialing' && state.daysLeft !== null) {
    return { kind: 'trial', daysLeft: state.daysLeft };
  }
  return null;
}

// EZD-1712 (Q-0794; vault/build/assumptions/EZD-1712.md Settled "Who is an office user"): the switches that make an
// active member an office user for the seat price, the same list as private.office_permission_keys(). Anyone else
// is a field or crew user (free), whatever the role is called.
export const OFFICE_PERMISSION_KEYS = [
  'create_projects',
  'edit_model',
  'issue_permit_sets',
  'issue_revisions',
  'send_to_client',
  'settings_company',
  'settings_users',
  'settings_title_block',
  'settings_sheet_presets',
  'settings_defaults',
  'settings_catalog',
  'settings_render_models',
  'settings_code_edition',
  'settings_libraries',
  'settings_system_status',
] as const;

const OFFICE_KEY_SET: ReadonlySet<string> = new Set(OFFICE_PERMISSION_KEYS);

/** True when the granted switches make the member an office user (Q-0794). */
export function isOfficeUser(grantedKeys: readonly string[]): boolean {
  return grantedKeys.some((k) => OFFICE_KEY_SET.has(k));
}

/** Office users past the included ones: the Stripe extra-seat quantity (Q-0237). */
export function extraOfficeSeats(officeUsers: number): number {
  return Math.max(0, officeUsers - PLAN.includedOfficeUsers);
}

/** The meter's counts (public.billing_seats). */
export type SeatCounts = { office: number; field: number };
