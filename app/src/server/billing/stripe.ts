// EZD-1711 (Q-0236; vault/build/assumptions/EZD-1711.md Settled "Card data", "Outside services and stubs"): the
// only Stripe calls EZ Draft makes. Card data never reaches EZ Draft: Stripe-hosted Checkout adds a card and starts
// paying; the Stripe customer portal changes the card, cancels and shows invoices. STRIPE_MODE=stub (tests) answers
// without any network call; live mode uses the official `stripe` package with STRIPE_SECRET_KEY. Server only.
import 'server-only';
import { createHash } from 'node:crypto';
import Stripe from 'stripe';
import type { BillingConfig } from './config';

export type StripeBilling = {
  /**
   * A Checkout session; answers its hosted URL. setup: adds a card for the existing subscription (the trial
   * started with no card, Q-0237). subscribe: a new subscription to the base price after the old one ended.
   */
  checkoutUrl(input: {
    customer: string;
    returnUrl: string;
    kind: 'setup' | 'subscribe';
  }): Promise<string>;
  /** A customer portal session; answers its hosted URL. */
  portalUrl(input: { customer: string; returnUrl: string }): Promise<string>;
  /** After Checkout (setup) completes: the new card becomes the customer's card for invoices. */
  useSetupCard(input: { customer: string; setupIntent: string }): Promise<void>;
  /**
   * EZD-1712 (Q-0237): sets the subscription's extra office seat quantity (office users past the 5 included) on the
   * seat price, with Stripe's usual part-month charge. Absolute, so a repeat with the same key changes nothing.
   */
  setExtraSeats(input: { subscription: string; quantity: number; idempotencyKey: string }): Promise<void>;
  /**
   * EZD-1713 (Q-0237 "Free trial: 14 days, no card"): the new company's Stripe customer and its subscription to
   * the base price on a 14-day trial with no card; a trial that ends with no card pauses the subscription
   * (EZD-1711 starts the 14 days of view and export from then). `key` (the sign-up row id) makes a repeat of the
   * same sign-up answer the same customer and subscription.
   */
  startTrial(input: { company: string; email: string; key: string }): Promise<TrialStart>;
  /**
   * EZD-1714 (Q-0372 "extras go to Stripe as metered usage keyed by render id"): one extra render's dollars ($1 a
   * credit) as a meter event on the customer, identified by the render id, so a repeat is not counted twice.
   */
  reportRenderUsage(input: { customer: string; renderId: string; dollars: number }): Promise<void>;
};

export type StubUsageCall = { customer: string; renderId: string; dollars: number };

export type TrialStart = { customer: string; subscription: string | null; trialEndsAt: Date };

/** Q-0237: the free trial is 14 days. */
export const TRIAL_DAYS = 14;

export type StubSeatCall = { subscription: string; quantity: number; idempotencyKey: string };

export const STUB_CHECKOUT_MARK = 'stripe_stub=checkout';
export const STUB_PORTAL_MARK = 'stripe_stub=portal';

function withMark(url: string, mark: string): string {
  return url.includes('?') ? `${url}&${mark}` : `${url}?${mark}`;
}

/**
 * The stub; `seatCalls` (tests) records each extra seat quantity it is given, `usageCalls` each extra render's usage
 * (one per render id, as Stripe's identifier keeps it).
 */
export function stubStripeBilling(
  seatCalls?: StubSeatCall[],
  usageCalls?: StubUsageCall[],
): StripeBilling {
  return {
    reportRenderUsage: async (input) => {
      if (usageCalls === undefined || usageCalls.some((c) => c.renderId === input.renderId)) return;
      usageCalls.push({ ...input });
    },
    checkoutUrl: async ({ returnUrl }) => withMark(returnUrl, STUB_CHECKOUT_MARK),
    portalUrl: async ({ returnUrl }) => withMark(returnUrl, STUB_PORTAL_MARK),
    useSetupCard: async () => {},
    setExtraSeats: async (input) => {
      seatCalls?.push({ ...input });
    },
    // Ids in Stripe's own shape, worked out from the key alone, so a repeat answers the same ones.
    startTrial: async ({ key }) => {
      const id = createHash('sha256').update(key, 'utf8').digest('hex').slice(0, 24);
      return {
        customer: `cus_stub${id}`,
        subscription: `sub_stub${id}`,
        trialEndsAt: new Date(Date.now() + TRIAL_DAYS * 24 * 60 * 60 * 1000),
      };
    },
  };
}

function liveStripeBilling(config: BillingConfig): StripeBilling {
  if (config.secretKey === null) throw new Error('stripe_secret_key_not_set');
  const stripe = new Stripe(config.secretKey);
  return {
    async checkoutUrl({ customer, returnUrl, kind }) {
      if (kind === 'subscribe' && config.basePriceId === null) throw new Error('stripe_price_not_set');
      const session = await stripe.checkout.sessions.create(
        kind === 'setup'
          ? { mode: 'setup', customer, currency: 'usd', success_url: returnUrl, cancel_url: returnUrl }
          : {
              mode: 'subscription',
              customer,
              line_items: [{ price: config.basePriceId as string, quantity: 1 }],
              automatic_tax: { enabled: true },
              customer_update: { address: 'auto' },
              success_url: returnUrl,
              cancel_url: returnUrl,
            },
      );
      if (!session.url) throw new Error('stripe_checkout_no_url');
      return session.url;
    },
    async portalUrl({ customer, returnUrl }) {
      const session = await stripe.billingPortal.sessions.create({ customer, return_url: returnUrl });
      return session.url;
    },
    async useSetupCard({ customer, setupIntent }) {
      const intent = await stripe.setupIntents.retrieve(setupIntent);
      const pm = typeof intent.payment_method === 'string' ? intent.payment_method : intent.payment_method?.id;
      if (!pm) return;
      await stripe.customers.update(customer, { invoice_settings: { default_payment_method: pm } });
      // A trial that ended with no card pauses the subscription; the new card resumes it.
      const paused = await stripe.subscriptions.list({ customer, status: 'paused', limit: 10 });
      for (const sub of paused.data) await stripe.subscriptions.resume(sub.id);
    },
    async setExtraSeats({ subscription, quantity, idempotencyKey }) {
      if (config.seatPriceId === null) throw new Error('stripe_price_not_set');
      const items = await stripe.subscriptionItems.list({ subscription, limit: 100 });
      const item = items.data.find((i) => i.price.id === config.seatPriceId);
      if (quantity <= 0) {
        if (item) await stripe.subscriptionItems.del(item.id, {}, { idempotencyKey });
        return;
      }
      if (item) {
        if (item.quantity !== quantity) {
          await stripe.subscriptionItems.update(item.id, { quantity }, { idempotencyKey });
        }
        return;
      }
      await stripe.subscriptionItems.create(
        { subscription, price: config.seatPriceId, quantity },
        { idempotencyKey },
      );
    },
    async reportRenderUsage({ customer, renderId, dollars }) {
      if (config.renderMeterEvent === null) throw new Error('stripe_meter_not_set');
      await stripe.billing.meterEvents.create(
        {
          event_name: config.renderMeterEvent,
          identifier: `render_${renderId}`,
          payload: { stripe_customer_id: customer, value: String(dollars) },
        },
        { idempotencyKey: `render_extra_usage-${renderId}` },
      );
    },
    async startTrial({ company, email, key }) {
      if (config.basePriceId === null) throw new Error('stripe_price_not_set');
      const customer = await stripe.customers.create(
        { name: company, email },
        { idempotencyKey: `signup-customer-${key}` },
      );
      const sub = await stripe.subscriptions.create(
        {
          customer: customer.id,
          items: [{ price: config.basePriceId, quantity: 1 }],
          trial_period_days: TRIAL_DAYS,
          trial_settings: { end_behavior: { missing_payment_method: 'pause' } },
          payment_settings: { save_default_payment_method: 'on_subscription' },
        },
        { idempotencyKey: `signup-subscription-${key}` },
      );
      const end = sub.trial_end ?? Math.floor(Date.now() / 1000) + TRIAL_DAYS * 24 * 60 * 60;
      return { customer: customer.id, subscription: sub.id, trialEndsAt: new Date(end * 1000) };
    },
  };
}

export function stripeBilling(config: BillingConfig): StripeBilling {
  return config.mode === 'stub' ? stubStripeBilling() : liveStripeBilling(config);
}
