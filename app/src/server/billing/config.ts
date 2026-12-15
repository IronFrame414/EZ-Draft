// EZD-1711 (vault/build/assumptions/EZD-1711.md Settled "Before Josh sets up Stripe", "Outside services and stubs"):
// billing is on only when the environment names a Stripe webhook secret and either a Stripe secret key (live) or
// STRIPE_MODE=stub (tests). With billing off there is no Billing section, no paywall and no billing route.
// Values are read per call and never logged.
//
// EZD-2106 (audit 2026-12-11 X13; AC-EZD-2106-1, -2): STRIPE_MODE=stub is for tests. On the production deploy
// (VERCEL_ENV 'production') it is ignored: billing is live with a secret key and off without one, so sign-up
// never opens there on the test stub. Unset, 'development' and 'preview' keep stub mode. This file stays free of
// imports (the request gate loads it); the error report for a refused stub is made by the caller
// (stubModeRefused, reported in server/onboarding/signup.ts).
export type BillingEnv = Readonly<Record<string, string | undefined>>;

export type BillingConfig = {
  mode: 'live' | 'stub';
  secretKey: string | null;
  webhookSecret: string;
  basePriceId: string | null;
  seatPriceId: string | null;
  /** EZD-1714: the Stripe meter's event name for extra renders (dollars, $1 a credit). */
  renderMeterEvent: string | null;
};

const nonEmpty = (v: string | undefined): string | null =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : null;

/**
 * EZD-2106: true when the production deploy names STRIPE_MODE=stub with a webhook secret, the setting that
 * would have put billing on the test stub. billingConfig ignores the stub there.
 */
export function stubModeRefused(env: BillingEnv = process.env): boolean {
  return (
    env.VERCEL_ENV === 'production' && env.STRIPE_MODE === 'stub' && nonEmpty(env.STRIPE_WEBHOOK_SECRET) !== null
  );
}

export function billingConfig(env: BillingEnv = process.env): BillingConfig | null {
  const webhookSecret = nonEmpty(env.STRIPE_WEBHOOK_SECRET);
  if (webhookSecret === null) return null;
  const secretKey = nonEmpty(env.STRIPE_SECRET_KEY);
  const stub = env.STRIPE_MODE === 'stub' && env.VERCEL_ENV !== 'production';
  if (!stub && secretKey === null) return null;
  return {
    mode: stub ? 'stub' : 'live',
    secretKey,
    webhookSecret,
    basePriceId: nonEmpty(env.STRIPE_PRICE_BASE),
    seatPriceId: nonEmpty(env.STRIPE_PRICE_SEAT),
    renderMeterEvent: nonEmpty(env.STRIPE_RENDER_METER_EVENT),
  };
}

export function billingEnabled(env: BillingEnv = process.env): boolean {
  return billingConfig(env) !== null;
}
