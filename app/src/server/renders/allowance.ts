// EZD-1117 (R24 #18; S08 Render spend "Dollars spent against the company allowance. Read only. Allowance auto-refills
// when used up and notifies the owner."; 03d render_allowance; 13b R2; vault/build/assumptions/EZD-1117.md Settled):
// the reads of the company render allowance. The spend itself is charged in the database when a render finishes
// (20261209050000_render_allowance_spend.sql). Every figure is a money field: callers pass `costs` (See company costs)
// and nothing is read without it.
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AllowanceSetting,
  AllowanceSpend,
  RenderTier,
  TierSpend,
} from '../../lib/render-settings/models';
import type { Database } from '../db/database.types';

type Client = SupabaseClient<Database>;

/** The allowance (null: never saved) and this period's spend and refills (lib/render-settings/models.ts). */
export type AllowanceSummary = AllowanceSpend & { allowance: AllowanceSetting | null };

const TIERS: readonly RenderTier[] = ['fast', 'standard', 'photoreal'];

const cents = (v: unknown): number => Math.round(Number(v ?? 0) * 100) / 100;

type RawSummary = {
  allowance: null | {
    amountUsd: unknown;
    balanceUsd: unknown;
    refillAmountUsd: unknown;
    lastRefilledAt: string;
  };
  tiers: Partial<Record<RenderTier, { count: unknown; usd: unknown }>>;
  refills: { at: string; refillUsd: unknown; notified: unknown }[];
};

/** S15f's allowance card: the allowance, this period's spend and the refill history. Only with See company costs. */
export async function loadAllowanceSummary(client: Client): Promise<AllowanceSummary> {
  const { data, error } = await client.rpc('render_allowance_summary');
  if (error) throw error;
  const raw = data as unknown as RawSummary;
  const tiers = Object.fromEntries(
    TIERS.map((t) => {
      const s = raw.tiers?.[t];
      return [t, { count: Number(s?.count ?? 0), spentUsd: cents(s?.usd) }];
    }),
  ) as Record<RenderTier, TierSpend>;
  const used = TIERS.reduce(
    (sum, t) => ({
      count: sum.count + tiers[t].count,
      spentUsd: cents(sum.spentUsd + tiers[t].spentUsd),
    }),
    { count: 0, spentUsd: 0 },
  );
  return {
    allowance: raw.allowance
      ? {
          amountUsd: cents(raw.allowance.amountUsd),
          balanceUsd: cents(raw.allowance.balanceUsd),
          refillAmountUsd: cents(raw.allowance.refillAmountUsd),
          lastRefilledAt: raw.allowance.lastRefilledAt,
        }
      : null,
    tiers,
    used,
    refills: (raw.refills ?? []).map((r) => ({
      at: r.at,
      refillUsd: cents(r.refillUsd),
      notified: Array.isArray(r.notified) ? r.notified.map(String) : [],
    })),
  };
}

/**
 * "Allowance left" for the Render screens (board S08 left panel and status bar, S08b inspector): the balance in
 * dollars, null when the company has no allowance yet. Read under the member's session (RLS: their own company);
 * the caller decides See company costs.
 */
export async function loadAllowanceLeft(client: Client): Promise<number | null> {
  const { data, error } = await client.from('render_allowance').select('balance_usd').maybeSingle();
  if (error) throw error;
  return data === null ? null : cents(data.balance_usd);
}
