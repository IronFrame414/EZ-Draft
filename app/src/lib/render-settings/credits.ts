// EZD-1714 (Q-0372; AC-EZD-1714-1, -4, -5): render credits for a company on credits (paying, not billing exempt).
// Browser and server; no message keys, so the Render screen imports it without the Settings page's messages.
import type { RenderTier } from './registry';
/** Credits each tier uses (Q-0372: fast 1, standard 2, photoreal 5). */
export const TIER_CREDITS: Readonly<Record<RenderTier, number>> = {
  fast: 1,
  standard: 2,
  photoreal: 5,
};
/** Credits granted each month (Q-0372). */
export const MONTHLY_CREDITS = 100;
/** Dollars an extra render costs per credit (Q-0372). */
export const EXTRA_USD_PER_CREDIT = 1;

/**
 * The company's credits this month (public.render_credit_summary). none: not limited by credits (Worth Properties or a
 * company with no billing account), no credit display; trial: renders blocked with a notice. Never a provider cost.
 */
export type RenderCredits =
  | { mode: 'none' }
  | { mode: 'trial' }
  | {
      mode: 'credits';
      granted: number;
      carriedOver: number;
      used: number;
      /** Credits left on the record this month. */
      left: number;
      /** Credits held by renders queued or running (used when they finish). */
      held: number;
      extraCount: number;
      /** Extras this month in dollars; only with See company costs. */
      extraUsd?: number;
    };
