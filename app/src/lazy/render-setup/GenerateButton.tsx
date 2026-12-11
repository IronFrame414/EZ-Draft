'use client';
// EZD-1109 (S08 Controls "Generate · [$ estimate] | Inspector, primary | Queues the render job ... | Disabled until an
// angle is chosen. Hidden without the tier's permission. No spending block."; S08 States "No angle chosen: ... Generate
// disabled", "Offline: setup viewable; Generate disabled", "Allowance used up: ... Generate stays enabled"; board
// S08Render "Generate · $0.06"; AC-EZD-1109-2; vault/build/assumptions/EZD-1109.md Settled "Dollars without See company
// costs", "Tier with no model set"). The inspector's primary button, with the selected tier's estimate for the image
// count, and the status bar's Tier.
// EZD-1118 (vault/build/assumptions/EZD-1118.md Settled "What Generate queues", "Wording for Josh to confirm"): with
// options queued by Render A/B/C, the options are named above the button with the charge note, and the estimate is for
// every option's images.
// EZD-1104a (vault/build/assumptions/EZD-1104a.md Settled "a note shows on the Render screen"): one grey note line
// above the button when Use local worker first is on and the connected worker is offline.
// EZD-1714 (Q-0372 "an extra render needs a confirm ("This render is extra: $N on your next bill") every time"; "Trial:
// renders blocked with a notice"; AC-EZD-1714-2, -4): for a company on credits the button shows the press's credits
// (never a dollar price), an extra press waits for the confirm in place of the button, and a trialing company sees
// the notice with Generate disabled.
import { type ReactElement } from 'react';
import { Icon } from '../../components/icon/Icon';
import type { ValueStore } from '../../editor/shared/value-store';
import { useOnline } from '../../lib/network/online';
import { useT } from '../../lib/messages';
import type { RenderSetupState } from './angle';
import type { Generate } from './generate';
import { TIER_NAME, useGenerate } from './QualityPanel';
import { useSetup } from './StepBar';
import { estimateCredits, estimateUsd, formatUsd, selectedTier, sizeLabel } from './tiers';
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
  const options = s.options ?? [];
  const each = estimateUsd(card, g.count);
  const estimate =
    each === null || options.length === 0 ? each : Math.round(each * 100 * options.length) / 100;
  const [a, b, c] = options.map((o) => o.label);
  const many = g.count > 1;
  const names =
    a === undefined
      ? null
      : b === undefined
        ? many
          ? t('office.render_setup.options.one_many', { a, n: g.count })
          : t('office.render_setup.options.one', { a })
        : c === undefined
          ? many
            ? t('office.render_setup.options.two_many', { a, b, n: g.count })
            : t('office.render_setup.options.two', { a, b })
          : many
            ? t('office.render_setup.options.three_many', { a, b, c, n: g.count })
            : t('office.render_setup.options.three', { a, b, c });
  const sending = g.result.status === 'sending';
  const trial = g.credits?.mode === 'trial' || g.result.status === 'trial';
  const credits = estimateCredits(card, g.count * Math.max(1, options.length));
  const disabled =
    s.angle === null || card === null || !card.hasModel || !online || sending || trial;
  if (g.result.status === 'confirm') {
    return (
      <div
        className={styles.generate}
        role="alertdialog"
        aria-labelledby="render-extra-confirm"
        data-testid="render-extra"
      >
        <p className={styles.hint} id="render-extra-confirm" data-testid="render-extra-text">
          {t('office.render_setup.extra.confirm', { amount: formatUsd(g.result.extraUsd) })}
        </p>
        <button
          type="button"
          className={styles.generateButton}
          disabled={!online}
          data-testid="render-extra-go"
          onClick={() => void generate.confirmExtra()}
        >
          <Icon name="auto_awesome" size={16} />
          {t('office.render_setup.extra.go')}
        </button>
        <button
          type="button"
          className={styles.link}
          data-testid="render-extra-cancel"
          onClick={() => generate.cancelExtra()}
        >
          {t('office.render_setup.extra.cancel')}
        </button>
      </div>
    );
  }
  return (
    <div className={styles.generate}>
      {names !== null ? (
        <p className={styles.hint} data-testid="render-generate-options">
          {names}
          <br />
          {t('office.render_setup.options.charged')}
        </p>
      ) : null}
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
      {trial ? (
        <p className={styles.hint} role="status" data-testid="render-generate-trial">
          {t('office.render_setup.trial')}
        </p>
      ) : null}
      {g.workerOffline === true ? (
        <p className={styles.hint} data-testid="render-generate-worker-offline">
          {t('office.render_setup.generate.worker_offline')}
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
        {credits !== null
          ? t('office.render_setup.generate.button_credits', { count: credits })
          : estimate === null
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
