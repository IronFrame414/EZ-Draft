// EZD-1109 (S08 Controls "Quality: Fast | 'Quick check · ~30 s', estimated $ cost. | Run fast renders.", "Quality:
// Standard", "Quality: Photoreal"; S08 Data shown "tiers with time, resolution, estimated dollar cost (per-tier price
// from settings)"; S08 Permissions "Controls a user lacks permission for are hidden"; AC-EZD-1109-1;
// vault/build/assumptions/EZD-1109.md Settled "Dollars without See company costs", "Tier with no model set";
// EZD-1103 Open "Cost when the owner has not entered a price for the tier": $0). The Quality cards' data for one
// member: only the tiers they may run, each with whether a model is set, the model's output size, and the price per
// render only with See company costs (the key is never sent otherwise; 13b R2). Read under the member's session
// (render_tier_model RLS: their own company).
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  RENDER_TIERS,
  availableModels,
  modelByKey,
  modelOfRow,
  type OutputSize,
  type RenderTier,
} from '../../lib/render-settings/registry';
import type { Database } from '../db/database.types';

// The stub model is offered outside production only (as render-settings.ts isProduction; not imported, so this route
// carries no Settings page messages).
const isProduction = (): boolean => process.env.VERCEL_ENV === 'production';

type Client = SupabaseClient<Database>;

export type TierCard = {
  tier: RenderTier;
  /** A model is set for the tier (and offered here); Generate is disabled for a tier without one. */
  hasModel: boolean;
  /** The tier's model's output size; null without a model. */
  outputSize: OutputSize | null;
  /** Dollars per render (0 when the owner entered none); present only with See company costs. */
  costUsd?: number;
};

export async function loadTierCards(
  client: Client,
  opts: { canRun: (tier: RenderTier) => boolean; costs: boolean; production?: boolean },
): Promise<TierCard[]> {
  const tiers = RENDER_TIERS.filter((t) => opts.canRun(t));
  if (tiers.length === 0) return [];
  const { data, error } = await client
    .from('render_tier_model')
    .select('tier, provider, model_id, output_size, cost_usd_per_render')
    .in('tier', tiers);
  if (error) throw error;
  const byTier = new Map((data ?? []).map((r) => [r.tier, r]));
  const models = availableModels(opts.production ?? isProduction());
  return tiers.map((tier) => {
    const row = byTier.get(tier);
    const model = row ? modelOfRow(row) : null;
    const offered = model !== null && modelByKey(model.key, models) !== null;
    const card: TierCard = {
      tier,
      hasModel: offered,
      outputSize: offered ? model.outputSize : null,
    };
    if (opts.costs) {
      const cost = row?.cost_usd_per_render;
      card.costUsd = cost === null || cost === undefined ? 0 : Number(cost);
    }
    return card;
  });
}
