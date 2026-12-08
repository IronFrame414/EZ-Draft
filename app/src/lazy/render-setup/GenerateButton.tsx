'use client';
// EZD-1109 (S08 Controls "Generate · [$ estimate] | Inspector, primary | Queues the render job ... | Disabled until an
// angle is chosen. Hidden without the tier's permission. No spending block."; S08 States "No angle chosen: ... Generate
// disabled", "Offline: setup viewable; Generate disabled", "Allowance used up: ... Generate stays enabled"; board
// S08Render "Generate · $0.06"; AC-EZD-1109-2; vault/build/assumptions/EZD-1109.md Settled "Dollars without See company
// costs", "Tier with no model set"). The inspector's primary button, with the selected tier's estimate for the image
// count, and the status bar's Tier.
import { type ReactElement } from 'react';
import { Icon } from '../../components/icon/Icon';
import type { ValueStore } from '../../editor/shared/value-store';
import { useOnline } from '../../lib/network/online';
import { useT } from '../../lib/messages';
import type { RenderSetupState } from './angle';
import type { Generate } from './generate';
import { TIER_NAME, useGenerate } from './QualityPanel';
import { useSetup } from './StepBar';
import { estimateUsd, formatUsd, selectedTier, sizeLabel } from './tiers';
import styles from './RenderSetup.module.css';

export function GenerateButton({
  setup,
  generate,
}: {
  setup: ValueStore<RenderSetupState>;
  generate: Generate;
}): ReactElement | null {
  const t = useT();
  const s = useSetup(setup);
  const g = useGenerate(generate);
  const online = useOnline();
  const card = selectedTier(g.tiers.list, g.picked);
  // Hidden without any tier's permission (the cards are hidden too).
  if (g.tiers.status !== 'loading' && card === null) return null;
  const estimate = estimateUsd(card, g.count);
  const sending = g.result.status === 'sending';
  const disabled = s.angle === null || card === null || !card.hasModel || !online || sending;
  return (
    <div className={styles.generate}>
      {g.result.status === 'queued' ? (
        <p className={styles.hint} role="status" data-testid="render-generate-queued">
          {t('office.render_setup.generate.queued', { count: g.result.renderNos.length })}
        </p>
      ) : null}
      {g.result.status === 'failed' ? (
        <p className={styles.error} role="alert" data-testid="render-generate-failed">
          {t('office.render_setup.generate.failed')}
        </p>
      ) : null}
      {!online ? (
        <p className={styles.hint} data-testid="render-generate-offline">
          {t('office.render_setup.generate.offline')}
        </p>
      ) : null}
      <button
        type="button"
        className={styles.generateButton}
        disabled={disabled}
        aria-busy={sending ? true : undefined}
        data-testid="render-generate"
        onClick={() => void generate.run()}
      >
        <Icon name="auto_awesome" size={16} />
        {estimate === null
          ? t('office.render_setup.generate.button')
          : t('office.render_setup.generate.button_cost', { cost: formatUsd(estimate) })}
      </button>
    </div>
  );
}

/** The status bar's Tier (S08 Layout "Status bar adds ... Tier"; board "Tier Standard · 2K"). */
export function TierStatus({
  setup,
  generate,
}: {
  setup: ValueStore<RenderSetupState>;
  generate: Generate;
}): ReactElement | null {
  const t = useT();
  const s = useSetup(setup);
  const g = useGenerate(generate);
  const card = selectedTier(g.tiers.list, g.picked);
  if (s.angle === null || card === null) return null;
  return (
    <span className={styles.statusItem} data-testid="render-status-tier">
      <span className={styles.statusKey}>{t('office.render_setup.status.tier')}</span>
      {t(TIER_NAME[card.tier])}
      {card.outputSize !== null ? ` · ${sizeLabel(card.outputSize)}` : ''}
    </span>
  );
}
