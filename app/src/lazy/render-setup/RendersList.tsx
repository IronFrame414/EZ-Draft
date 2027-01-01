'use client';
// EZD-1110 (board S08Render: the Renders strip under the preview, "Renders", rows "Render 1 · Daylight" / "Standard ·
// Oct 8" with a status pill, "+ Render 3 · in setup"; S08 Controls "Renders list row ... Row shows thumbnail, name,
// tier, date, status pill (Needs review, Approved, Rejected, Client-ready, Model changed, Outdated, Hidden)"; S08
// States "Render pending (queued / running): row shows progress and estimated time; editor stays usable", "Render
// failed: row shows error and Retry", "Permission-denied: tiers and actions the user lacks are hidden"; Q-0771 "failed
// row"; vault/build/assumptions/EZD-1110.md). EZD-1111: the row's name opens its Render view (08b).
// EZD-3143 (2.5D build spec "Flow of one render" steps 3 to 6): a bundle render's pill reads Queued, Rendering, Done or
// Failed (no tier time or progress), and a failed one's line is the message for its error code.
// EZD-3145 (AC-EZD-3145-2): a bundle render's row shows its quality level (Preview or Final) in place of the tier.
// EZD-3146 (2.5D build spec "Image rules"): a render whose project model was edited after it was requested shows
// "Out of date" (outOfDate from the list read), whatever its status or Model changed choice.
import { useEffect, useSyncExternalStore, type ReactElement } from 'react';
import { Icon } from '../../components/icon/Icon';
import type { ValueStore } from '../../editor/shared/value-store';
import { useT } from '../../lib/messages';
import { bundleShown, failureMessage } from '../../lib/renders/bundle-status';
import type { MessageKey } from '../../server/messages/catalog';
import { shortDay, type RenderSetupState } from './angle';
import type { Generate } from './generate';
import { QUALITY_NAME } from './QualityPanel';
import { isRunning, type RenderListRow, type RendersList as List } from './renders-list';
import { useSetup } from './StepBar';
import styles from './RenderSetup.module.css';

const TIER_NAME = {
  fast: 'office.render_setup.quality.name.fast',
  standard: 'office.render_setup.quality.name.standard',
  photoreal: 'office.render_setup.quality.name.photoreal',
} as const satisfies Record<RenderListRow['tier'], MessageKey>;

const TIER_TIME = {
  fast: 'office.render_setup.renders.time.fast',
  standard: 'office.render_setup.renders.time.standard',
  photoreal: 'office.render_setup.renders.time.photoreal',
} as const satisfies Record<RenderListRow['tier'], MessageKey>;

/** The pill's look: review (amber), good (green), bad (red), muted, running (cobalt). */
function tone(status: RenderListRow['status']): 'review' | 'good' | 'bad' | 'muted' | 'running' {
  if (status === 'needs_review') return 'review';
  if (status === 'approved' || status === 'client_ready') return 'good';
  if (status === 'failed' || status === 'rejected') return 'bad';
  if (status === 'pending' || status === 'running') return 'running';
  return 'muted';
}

export function RendersList({
  setup,
  list,
  generate,
}: {
  setup: ValueStore<RenderSetupState>;
  list: List;
  generate: Generate;
}): ReactElement {
  const t = useT();
  const { angle } = useSetup(setup);
  const state = useSyncExternalStore(list.subscribe, list.get, list.get);
  const queued = useSyncExternalStore(
    generate.subscribe,
    () => generate.get().result,
    () => generate.get().result,
  );

  // The chosen angle's list; read again when Generate queues renders.
  useEffect(() => {
    void list.load(angle);
  }, [list, angle, queued]);
  useEffect(() => () => list.stop(), [list]);

  const pill = (r: RenderListRow): string => {
    const shown = r.bundle ? bundleShown(r.status) : null;
    if (shown !== null) return t(`office.render_setup.renders.bundle.${shown}`);
    const time = t(TIER_TIME[r.tier]);
    if (r.status === 'pending') return t('office.render_setup.renders.status.pending', { time });
    if (r.status === 'running')
      return t('office.render_setup.renders.status.running', { progress: r.progress ?? 0, time });
    return t(`office.render_setup.renders.status.${r.status}` as MessageKey);
  };

  return (
    <section
      className={styles.renders}
      aria-label={t('office.render_setup.renders.title')}
      data-testid="render-list"
    >
      <span className={styles.rendersTitle}>{t('office.render_setup.renders.title')}</span>
      {state.status === 'failed' ? (
        <span className={styles.rendersNote} role="alert">
          {t('office.render_setup.renders.load_failed')}
        </span>
      ) : null}
      <ul className={styles.rendersRows}>
        {state.rows.map((r) => (
          <li
            key={r.id}
            className={styles.renderRow}
            data-testid="render-row"
            data-status={r.status}
            data-render-no={r.renderNo}
          >
            {r.thumbUrl !== null ? (
              <img className={styles.renderThumb} src={r.thumbUrl} alt="" />
            ) : (
              <span className={styles.renderThumb} aria-hidden="true" />
            )}
            <span className={styles.renderText}>
              <a
                className={styles.renderName}
                href={list.viewHref(r.id)}
                data-testid="render-row-open"
              >
                {r.name ??
                  (r.style
                    ? t('office.render_setup.renders.row_name', { n: r.renderNo, style: r.style })
                    : t('office.render_setup.renders.row_name_plain', { n: r.renderNo }))}
              </a>
              <span className={styles.renderMeta}>
                {r.status === 'failed'
                  ? r.bundle
                    ? t(`office.render_setup.renders.error.${failureMessage(r.errorText)}`)
                    : t('office.render_setup.renders.failed_note')
                  : t('office.render_setup.renders.row_meta', {
                      tier: t(r.quality !== undefined ? QUALITY_NAME[r.quality] : TIER_NAME[r.tier]),
                      date: shortDay(r.createdAt),
                    })}
              </span>
            </span>
            <span
              className={styles.renderPill}
              data-tone={tone(r.status)}
              data-testid="render-pill"
              {...(isRunning(r) ? { role: 'status' } : {})}
            >
              {pill(r)}
            </span>
            {r.modelChanged ? (
              <span
                className={styles.renderPill}
                data-tone="review"
                data-testid="render-model-changed"
              >
                {t('office.render_setup.renders.model_changed')}
              </span>
            ) : null}
            {r.outOfDate ? (
              <span className={styles.renderPill} data-tone="review" data-testid="render-out-of-date">
                {t('office.render_setup.renders.out_of_date')}
              </span>
            ) : null}
            {r.status === 'failed' && state.retryTiers.includes(r.tier) ? (
              <button
                type="button"
                className={styles.renderRetry}
                disabled={state.retrying !== null}
                data-testid="render-retry"
                onClick={() => void list.retry(r.id)}
              >
                {t('office.render_setup.renders.retry')}
              </button>
            ) : null}
            {r.freeRedo && state.retryTiers.includes(r.tier) ? (
              <button
                type="button"
                className={styles.renderRetry}
                disabled={Boolean(state.redoing)}
                data-testid="render-redo"
                onClick={() => void list.redo(r.id)}
              >
                {t('office.render_setup.list.redo')}
              </button>
            ) : null}
            {state.redoFailed === r.id ? (
              <span className={styles.rendersNote} role="alert">
                {t('office.render_setup.generate.failed')}
              </span>
            ) : null}
            {state.retryFailed === r.id ? (
              <span className={styles.rendersNote} role="alert">
                {state.retryRefusal === 'render_trial'
                  ? t('office.render_setup.trial')
                  : state.retryRefusal === 'render_extra_confirm'
                    ? t('office.render_setup.extra.refused')
                    : t('office.render_setup.renders.retry_failed')}
              </span>
            ) : null}
          </li>
        ))}
        {state.nextRenderNo !== null ? (
          <li className={styles.renderInSetup} data-testid="render-in-setup">
            <Icon name="add" size={16} />
            {t('office.render_setup.renders.in_setup', { n: state.nextRenderNo })}
          </li>
        ) : null}
      </ul>
    </section>
  );
}
