'use client';
// EZD-1109 (S08 Controls "Quality: Fast | 'Quick check · ~30 s', estimated $ cost. | Run fast renders.", "Quality:
// Standard | 'Client review · 2K · ~2 min', estimated $ cost. | Run standard renders. Selected in mockup.", "Quality:
// Photoreal | 'Sheets R1.0 · 4K · ~6 min', estimated $ cost. | Run photoreal renders."; S08 Permissions "Controls a user
// lacks permission for are hidden"; board S08Render Quality cards; AC-EZD-1109-1 "Without Run photoreal renders the
// Photoreal card is absent"; vault/build/assumptions/EZD-1109.md Settled "Dollars without See company costs", "Tier with
// no model set"). The Quality cards: one radio card per tier the viewer may run (the route sends no other), with its
// time, resolution and price per render; and the image count (EZD-1103 Settled "Image count 1–4").
// EZD-1105 (Settled "Where the link shows": "Under the Photoreal card (EZD-1109), with Run photoreal renders"): the
// Render on this device part, given by the Render part, under the cards when the Photoreal card is there.
// EZD-1714 (Q-0372 "the tier picker shows credits per tier and the balance"): for a company on credits each card shows
// its credits per render and the panel the credits left this month (left less those held by queued renders).
import { useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import type { RenderTier } from '../../lib/render-settings/registry';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import type { Generate } from './generate';
import { COUNT_MAX, COUNT_MIN, formatUsd, selectedTier, sizeLabel, type TierCard } from './tiers';
import styles from './RenderSetup.module.css';

export const TIER_NAME: Record<RenderTier, MessageKey> = {
  fast: 'office.render_setup.quality.name.fast',
  standard: 'office.render_setup.quality.name.standard',
  photoreal: 'office.render_setup.quality.name.photoreal',
};

// The board's size where the tier has no model yet.
const BOARD_SIZE: Record<RenderTier, string> = { fast: '1K', standard: '2K', photoreal: '4K' };

export function useGenerate(g: Generate) {
  return useSyncExternalStore(g.subscribe, g.get, g.get);
}

function TierHint({ card }: { card: TierCard }): string {
  const t = useT();
  const size = card.outputSize !== null ? sizeLabel(card.outputSize) : BOARD_SIZE[card.tier];
  if (card.tier === 'fast') return t('office.render_setup.quality.hint.fast');
  if (card.tier === 'standard') return t('office.render_setup.quality.hint.standard', { size });
  return t('office.render_setup.quality.hint.photoreal', { size });
}

export function QualityPanel({
  generate,
  device = null,
}: {
  generate: Generate;
  /** EZD-1105: Render on this device, shown under the Photoreal card when the viewer may run Photoreal. */
  device?: ReactNode;
}): ReactElement | null {
  const t = useT();
  const g = useGenerate(generate);
  if (g.tiers.status === 'failed') {
    return (
      <section className={styles.section} data-testid="render-quality">
        <h3 className={styles.label}>{t('office.render_setup.quality.title')}</h3>
        <p className={styles.error} role="alert">
          {t('office.render_setup.quality.load_failed')}{' '}
          <button type="button" className={styles.link} onClick={() => void generate.loadTiers()}>
            {t('common.retry')}
          </button>
        </p>
      </section>
    );
  }
  // No tier the viewer may run: the cards are hidden (S08 Permissions).
  if (g.tiers.list.length === 0) return null;
  const chosen = selectedTier(g.tiers.list, g.picked);
  // Left less those held by queued renders, never below 0.
  const left = g.credits?.mode === 'credits' ? Math.max(0, g.credits.left - g.credits.held) : null;
  return (
    <section
      className={styles.section}
      aria-labelledby="render-quality-title"
      data-testid="render-quality"
    >
      <h3 id="render-quality-title" className={styles.label}>
        {t('office.render_setup.quality.title')}
      </h3>
      <div className={styles.tiers} role="radiogroup" aria-labelledby="render-quality-title">
        {g.tiers.list.map((card) => {
          const on = card.tier === chosen?.tier;
          return (
            <button
              key={card.tier}
              type="button"
              role="radio"
              aria-checked={on}
              className={styles.tierCard}
              data-testid={`render-tier-${card.tier}`}
              onClick={() => generate.pick(card.tier)}
            >
              <span className={styles.tierRadio} aria-hidden="true" />
              <span className={styles.rowText}>
                {t(TIER_NAME[card.tier])}
                <span className={styles.rowSub}>
                  <TierHint card={card} />
                </span>
                {!card.hasModel ? (
                  <span className={styles.tierNote} data-testid="render-tier-no-model">
                    {t('office.render_setup.quality.no_model')}
                  </span>
                ) : null}
              </span>
              {card.costUsd !== undefined ? (
                <span className={styles.tierCost} data-testid="render-tier-cost">
                  {formatUsd(card.costUsd)}
                </span>
              ) : null}
              {card.credits !== undefined ? (
                <span className={styles.tierCost} data-testid="render-tier-credits">
                  {t('office.render_setup.credits.per_render', { count: card.credits })}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      {left !== null ? (
        <p className={styles.hint} data-testid="render-credits-left">
          {t('office.render_setup.credits.left')} ·{' '}
          {t('office.render_setup.credits.left_value', { count: left })}
        </p>
      ) : null}
      {device !== null && g.tiers.list.some((c) => c.tier === 'photoreal') ? device : null}
      <label className={styles.countField}>
        <span className={styles.label}>{t('office.render_setup.quality.count')}</span>
        <select
          className={styles.countSelect}
          value={g.count}
          data-testid="render-count"
          onChange={(e) => generate.setCount(Number(e.currentTarget.value))}
        >
          {Array.from({ length: COUNT_MAX - COUNT_MIN + 1 }, (_, i) => COUNT_MIN + i).map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
    </section>
  );
}
