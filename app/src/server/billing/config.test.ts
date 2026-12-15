// EZD-2106 (audit 2026-12-11 X13): billing never runs on the test stub on the production deploy.
// AC-EZD-2106-1 and -2 are proven here, AC-EZD-2106-3 here (stubModeRefused) and in onboarding/signup.test.ts (the
// one report). AC-EZD-2106-4 ("The gate passes.") is the gate itself, `node scripts/check.mjs`, which runs this file.
import { describe, expect, it } from 'vitest';
import { billingConfig, billingEnabled, stubModeRefused } from './config';

const WEBHOOK = { STRIPE_WEBHOOK_SECRET: 'whsec_x' };
const STUB = { ...WEBHOOK, STRIPE_MODE: 'stub' };

describe('EZD-2106 billingConfig in production (AC-EZD-2106-1)', () => {
  it('STRIPE_MODE=stub with a webhook secret and a secret key gives live mode', () => {
    const config = billingConfig({ ...STUB, STRIPE_SECRET_KEY: 'sk_x', VERCEL_ENV: 'production' });
    expect(config).not.toBeNull();
    expect(config?.mode).toBe('live');
    expect(config?.secretKey).toBe('sk_x');
    expect(config?.webhookSecret).toBe('whsec_x');
  });

  it('STRIPE_MODE=stub with a webhook secret and no secret key gives null: billing is off', () => {
    expect(billingConfig({ ...STUB, VERCEL_ENV: 'production' })).toBeNull();
    expect(billingConfig({ ...STUB, STRIPE_SECRET_KEY: ' ', VERCEL_ENV: 'production' })).toBeNull();
    expect(billingEnabled({ ...STUB, VERCEL_ENV: 'production' })).toBe(false);
  });

  it('live billing in production is unchanged', () => {
    expect(billingConfig({ ...WEBHOOK, STRIPE_SECRET_KEY: 'sk_x', VERCEL_ENV: 'production' })?.mode).toBe('live');
    expect(billingConfig({ ...WEBHOOK, VERCEL_ENV: 'production' })).toBeNull();
  });
});

describe('EZD-2106 billingConfig outside production (AC-EZD-2106-2)', () => {
  it('VERCEL_ENV unset: STRIPE_MODE=stub gives stub mode, with or without a secret key', () => {
    expect(billingConfig(STUB)).toEqual({
      mode: 'stub',
      secretKey: null,
      webhookSecret: 'whsec_x',
      basePriceId: null,
      seatPriceId: null,
      renderMeterEvent: null,
    });
    expect(billingConfig({ ...STUB, STRIPE_SECRET_KEY: 'sk_x' })?.mode).toBe('stub');
  });

  it('VERCEL_ENV preview: STRIPE_MODE=stub gives stub mode, with or without a secret key', () => {
    expect(billingConfig({ ...STUB, VERCEL_ENV: 'preview' })?.mode).toBe('stub');
    expect(billingConfig({ ...STUB, STRIPE_SECRET_KEY: 'sk_x', VERCEL_ENV: 'preview' })?.mode).toBe('stub');
  });

  it('no webhook secret still turns billing off everywhere', () => {
    expect(billingConfig({ STRIPE_MODE: 'stub' })).toBeNull();
    expect(billingConfig({ STRIPE_MODE: 'stub', STRIPE_SECRET_KEY: 'sk_x', VERCEL_ENV: 'production' })).toBeNull();
  });
});

describe('EZD-2106 stubModeRefused (AC-EZD-2106-3)', () => {
  it('is true only in production with STRIPE_MODE=stub and a webhook secret', () => {
    expect(stubModeRefused({ ...STUB, VERCEL_ENV: 'production' })).toBe(true);
    expect(stubModeRefused({ ...STUB, STRIPE_SECRET_KEY: 'sk_x', VERCEL_ENV: 'production' })).toBe(true);
    expect(stubModeRefused(STUB)).toBe(false);
    expect(stubModeRefused({ ...STUB, VERCEL_ENV: 'preview' })).toBe(false);
    expect(stubModeRefused({ ...WEBHOOK, STRIPE_SECRET_KEY: 'sk_x', VERCEL_ENV: 'production' })).toBe(false);
    expect(stubModeRefused({ STRIPE_MODE: 'stub', VERCEL_ENV: 'production' })).toBe(false);
  });
});
