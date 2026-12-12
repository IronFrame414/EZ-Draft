// EZD-1109 (S08 Controls "Quality: Fast | 'Quick check · ~30 s', estimated $ cost.", "Quality: Standard | 'Client
// review · 2K · ~2 min' ... Selected in mockup.", "Quality: Photoreal | 'Sheets R1.0 · 4K · ~6 min'"; S08 Decision 1
// "Tiers are Fast, Standard and Photoreal, costed in dollars"; board S08Render Quality cards and "Generate · $0.06";
// vault/build/assumptions/EZD-1109.md). The Quality cards, pure: which tier is selected, the estimate, and the reading
// of the tiers route. The cards come only for the tiers the viewer may run (server/renders/tier-estimate.ts).
import type { OutputSize, RenderTier } from '../../lib/render-settings/registry';

/** One Quality card as the tiers route sends it (server/renders/tier-estimate.ts). */
export type TierCard = {
  tier: RenderTier;
  /** A model is set for the tier; Generate is disabled for a tier without one. */
  hasModel: boolean;
  /** The tier's model's output size; null without a model. */
  outputSize: OutputSize | null;
  /** Dollars per render; present only with See company costs. */
  costUsd?: number;
  /** EZD-1714: credits per render for a company on credits (no costUsd is sent then). */
  credits?: number;
};

/** EZD-1714: credits for `count` renders of the tier; null when the company is not on credits. */
export function estimateCredits(card: TierCard | null, count: number): number | null {
  if (card === null || card.credits === undefined) return null;
  return card.credits * clampCount(count);
}

/** The image count's range (EZD-1103 Settled "Image count 1–4"). */
export const COUNT_MIN = 1;
export const COUNT_MAX = 4;

/** The board's selected tier, else the first the viewer may run. */
export const PREFERRED_TIER: RenderTier = 'standard';

/** The tier shown selected: the one picked if it is still offered, else Standard, else the first card. */
export function selectedTier(
  cards: readonly TierCard[],
  picked: RenderTier | null,
): TierCard | null {
  return (
    cards.find((c) => c.tier === picked) ??
    cards.find((c) => c.tier === PREFERRED_TIER) ??
    cards[0] ??
    null
  );
}

export const clampCount = (n: number): number =>
  Math.min(COUNT_MAX, Math.max(COUNT_MIN, Number.isFinite(n) ? Math.round(n) : COUNT_MIN));

/** Dollars for `count` renders of the tier, to the cent; null without See company costs (no price sent). */
export function estimateUsd(card: TierCard | null, count: number): number | null {
  if (card === null || card.costUsd === undefined) return null;
  return Math.round(card.costUsd * 100 * clampCount(count)) / 100;
}

/** Dollars as the board shows them: $0.06, $1,250.00. */
export function formatUsd(v: number): string {
  return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** The output size as the board writes it (2K, 4K). */
export const sizeLabel = (s: OutputSize): string => s.toUpperCase();

export async function readTiers(
  projectId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<TierCard[]> {
  const res = await fetchImpl(`/api/projects/${encodeURIComponent(projectId)}/renders`, {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`http_${res.status}`);
  return ((await res.json()) as { tiers: TierCard[] }).tiers;
}
