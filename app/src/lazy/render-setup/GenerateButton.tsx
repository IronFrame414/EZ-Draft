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
// EZD-3144 (AC-EZD-3144-3): while the project has a Queued bundle render and no worker is online, the waiting note
// shows in place of that one.
// EZD-2240 (AC-EZD-2240-3): for a member who may open Settings > Render worker, the waiting note links there.
// EZD-1714 (Q-0372 "an extra render needs a confirm ("This render is extra: $N on your next bill") every time"; "Trial:
// renders blocked with a notice"; AC-EZD-1714-2, -4): for a company on credits the button shows the press's credits
// (never a dollar price), an extra press waits for the confirm in place of the button, and a trialing company sees
// the notice with Generate disabled.
// EZD-3147: a bundle render's button says Render.
// EZD-2133 (a11y audit 2026-12-11 A16; AC-EZD-2133-1, -2): the confirm is the shared inline dialog: focus moves to its
// Cancel, Tab stays inside, Escape is Cancel (nothing is spent), and when it closes focus goes back to Generate (as
// soon as Generate can take it).
// EZD-3145 (AC-EZD-3145-2): a bundle press's button shows no dollar amount or credit count, needs no AI model for its
// tier, and the status bar shows its quality level (Preview or Final) in place of the tier.
import Link from 'next/link';
import { useEffect, useRef, type ReactElement } from 'react';
import { InlineDialog } from '../../a11y/InlineDialog';
import { Icon } from '../../components/icon/Icon';
import type { ValueStore } from '../../editor/shared/value-store';
import { useOnline } from '../../lib/network/online';
import { useT } from '../../lib/messages';
import type { RenderSetupState } from './angle';
import type { Generate } from './generate';
import { QUALITY_NAME, TIER_NAME, useGenerate } from './QualityPanel';
import { useSetup } from './StepBar';
import { estimateCredits, estimateUsd, formatUsd, selectedTier, sizeLabel } from './tiers';
import styles from './RenderSetup.module.css';

export function GenerateButton({
  setup,
  generate,
  word = 'generate',
}: {
  setup: ValueStore<RenderSetupState>;
  generate: Generate;
  /** EZD-3147: a bundle render's press is Render (the 2.5D spec's word), with no estimate on it. */
  word?: 'generate' | 'render';
}): ReactElement | null {
  const t = useT();
  const s = useSetup(setup);
  const g = useGenerate(generate);
  const online = useOnline();
  const card = selectedTier(g.tiers.list, g.picked);
  const button = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const confirmed = useRef(false);
  const options = s.options ?? [];
  const each = g.bundle ? null : estimateUsd(card, g.count);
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
  const credits = g.bundle ? null : estimateCredits(card, g.count * Math.max(1, options.length));
  const disabled =
    s.angle === null ||
    card === null ||
    (!card.hasModel && !g.bundle) ||
    !online ||
    sending ||
    trial;
  const confirming = g.result.status === 'confirm';
  // The confirm takes Generate's place, so the dialog cannot hand focus back itself: once it has closed and Generate
  // can take focus (it is off while the render is sent), focus goes to it unless the user has moved on.
  useEffect(() => {
    if (confirming) {
      confirmed.current = true;
      return;
    }
    if (!confirmed.current || disabled) return;
    confirmed.current = false;
    const now = document.activeElement;
    if (now === null || now === document.body) button.current?.focus();
  });
  // Hidden without any tier's permission (the cards are hidden too).
  if (g.tiers.status !== 'loading' && card === null) return null;
  if (g.result.status === 'confirm') {
    return (
      <InlineDialog
        onClose={() => generate.cancelExtra()}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          cancel.current?.focus();
        }}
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
          ref={cancel}
          type="button"
          className={styles.link}
          data-testid="render-extra-cancel"
          onClick={() => generate.cancelExtra()}
        >
          {t('office.render_setup.extra.cancel')}
        </button>
      </InlineDialog>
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
      {g.workerWaiting === true ? (
        <p className={styles.hint} role="status" data-testid="render-generate-worker-waiting">
          {t('office.render_setup.generate.worker_waiting')}
          {g.workerSetupLink === true ? (
            <>
              {' '}
              <Link href="/settings/render-worker" data-testid="render-generate-worker-link">
                {t('office.render_setup.generate.worker_waiting_link')}
              </Link>
            </>
          ) : null}
        </p>
      ) : g.workerOffline === true ? (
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
        ref={button}
        type="button"
        className={styles.generateButton}
        disabled={disabled}
        aria-busy={sending ? true : undefined}
        data-testid="render-generate"
        onClick={() => void generate.run()}
      >
        <Icon name={word === 'render' ? 'photo_camera' : 'auto_awesome'} size={16} />
        {word === 'render'
          ? t('office.render_setup.generate.render')
          : credits !== null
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
  if (g.bundle) {
    return (
      <span className={styles.statusItem} data-testid="render-status-quality">
        <span className={styles.statusKey}>{t('office.render_setup.status.quality')}</span>
        {t(QUALITY_NAME[g.quality])}
      </span>
    );
  }
  return (
    <span className={styles.statusItem} data-testid="render-status-tier">
      <span className={styles.statusKey}>{t('office.render_setup.status.tier')}</span>
      {t(TIER_NAME[card.tier])}
      {card.outputSize !== null ? ` · ${sizeLabel(card.outputSize)}` : ''}
    </span>
  );
}
