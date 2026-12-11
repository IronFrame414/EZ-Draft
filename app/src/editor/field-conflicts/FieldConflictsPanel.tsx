'use client';

// EZD-1414 (04 Header card "N to review" pill: field conflicts; S17 Flag conflict to office "a conflict flag (field
// differs from drawing) with location, measurement, optional photo and note"; AC-EZD-1414-1; Q-0781: no board, built in
// the style of the nearest board, S21FieldMeasReview; vault/build/assumptions/EZD-1414.md Settled "The list", "How a
// conflict leaves the list"): the left panel part. Rows: object, room, measured / drawing / delta, photo, note,
// Foreman, time; "Show on plan" zooms to the pin; "Mark resolved" (Edit model) takes it off the list. The back arrow
// returns to the panel's tabs.
// EZD-1412 (S17 States "Revision conflict on reconnect ... the office sees them as conflicts"): below the pins, the
// phones' actions made on an older version (not applied): what, the version it was made on and the one issued since,
// note, who and when, and Mark resolved. They have no place on the plan, so no Show on plan.
import { useState, type ReactElement } from 'react';
import { Icon } from '../../components/icon/Icon';
import type { FieldConflictView, StaleActionView } from '../../lib/field-conflicts/types';
import { objectLabel } from '../../lib/field-measurements/label';
import { useT } from '../../lib/messages';
import { formatNotificationTime } from '../../lib/notifications/time';
import { deltaText } from '../field-measurements/review-ui';
import { valueText } from '../field-measurements/values';
import { useConflictsUi, type ConflictsUi } from './conflicts-ui';
import styles from './FieldConflicts.module.css';

export type FieldConflictsPanelProps = {
  ui: ConflictsUi;
  onClose: () => void;
  onRetry: () => void;
  /** Zooms the plan to the conflict's pin. */
  onShow: (c: FieldConflictView) => void;
  /** Mark resolved on a conflict pin or (EZD-1412) an action made on an older version; both by id. */
  onResolve: (c: { id: string }) => void;
  now?: Date;
};

export function FieldConflictsPanel({
  ui,
  onClose,
  onRetry,
  onShow,
  onResolve,
  now,
}: FieldConflictsPanelProps): ReactElement {
  const t = useT();
  const s = useConflictsUi(ui);
  const [photo, setPhoto] = useState<string | null>(null);
  const at = now ?? new Date();
  const time = (iso: string) => {
    const f = formatNotificationTime(iso, at);
    return t(f.key, f.params);
  };
  const view = s.load.kind === 'ready' ? s.load.view : null;
  const stale: readonly StaleActionView[] = view?.stale ?? [];
  const version = (r: StaleActionView['made']) =>
    r === null ? null : t(r.kind === 'rev' ? 'office.editor.rev' : 'office.editor.version', { n: r.no });

  return (
    <div className={styles.panel} data-testid="field-conflicts-panel">
      <div className={styles.panelHead}>
        <button
          type="button"
          className={styles.iconButton}
          aria-label={t('office.field_conflicts.back')}
          data-testid="field-conflicts-back"
          onClick={onClose}
        >
          <Icon name="arrow_back" size={18} />
        </button>
        <h2 className={styles.panelTitle}>{t('office.field_conflicts.title')}</h2>
      </div>

      {s.load.kind === 'loading' ? (
        <p className={styles.note} role="status">
          {t('office.field_conflicts.loading')}
        </p>
      ) : s.load.kind === 'failed' ? (
        <p className={styles.note} role="alert">
          {t('office.field_conflicts.load_failed')}{' '}
          <button type="button" className={styles.link} onClick={onRetry}>
            {t('office.field_conflicts.retry')}
          </button>
        </p>
      ) : view === null ? null : view.conflicts.length === 0 && stale.length === 0 ? (
        <p className={styles.note} data-testid="field-conflicts-empty">
          {t('office.field_conflicts.empty')}
        </p>
      ) : (
        <ul className={styles.list}>
          {view.conflicts.map((c) => {
            const label = objectLabel(c.object);
            return (
              <li
                key={c.id}
                className={styles.row}
                aria-current={s.shownId === c.id ? 'true' : undefined}
                data-testid="field-conflict-row"
                data-id={c.id}
              >
                <span className={styles.rowTop}>
                  <span className={styles.flag} aria-hidden="true">
                    <Icon name="compare_arrows" size={16} />
                  </span>
                  <span className={styles.rowTitle}>{t(label.key, label.params)}</span>
                  <span className={styles.pillAmber} data-testid="field-conflict-delta">
                    {deltaText(c.delta)}
                  </span>
                </span>
                <span className={styles.rowLine}>
                  {c.roomName === null ? '' : `${c.roomName} · `}
                  <span data-testid="field-conflict-values">
                    {t('office.field_conflicts.values', {
                      measured: valueText(c, c.measured),
                      drawing: valueText(c, c.drawing),
                    })}
                  </span>
                </span>
                {c.note === null ? null : (
                  <span className={styles.quote} data-testid="field-conflict-note">
                    {t('office.field_conflicts.quote', { note: c.note })}
                  </span>
                )}
                {c.photoUrl === null ? null : (
                  <button
                    type="button"
                    className={styles.thumb}
                    aria-label={t('office.field_conflicts.photo')}
                    data-testid="field-conflict-photo"
                    onClick={() => setPhoto(c.photoUrl)}
                  >
                    <img src={c.photoUrl} alt="" className={styles.thumbImage} />
                  </button>
                )}
                <span className={styles.rowLine} data-testid="field-conflict-by">
                  {c.flaggedBy === null
                    ? t('office.field_conflicts.flagged_at', { time: time(c.flaggedAt) })
                    : t('office.field_conflicts.flagged_by', { name: c.flaggedBy, time: time(c.flaggedAt) })}
                </span>
                <span className={styles.actions}>
                  <button
                    type="button"
                    className={styles.button}
                    data-testid="field-conflict-show"
                    onClick={() => onShow(c)}
                  >
                    <Icon name="my_location" size={16} />
                    {t('office.field_conflicts.show_on_plan')}
                  </button>
                  {view.canResolve ? (
                    <button
                      type="button"
                      className={styles.button}
                      data-testid="field-conflict-resolve"
                      disabled={s.busyId !== null}
                      onClick={() => onResolve(c)}
                    >
                      <Icon name="check" size={16} />
                      {t('office.field_conflicts.mark_resolved')}
                    </button>
                  ) : null}
                </span>
                {s.error?.id === c.id ? (
                  <span className={styles.error} role="alert">
                    {t(s.error.message)}
                  </span>
                ) : null}
              </li>
            );
          })}
          {stale.map((a) => {
            const made = version(a.made);
            const current = version(a.current);
            return (
              <li key={a.id} className={styles.row} data-testid="field-conflict-stale" data-id={a.id}>
                <span className={styles.rowTop}>
                  <span className={styles.flag} aria-hidden="true">
                    <Icon name="history" size={16} />
                  </span>
                  <span className={styles.rowTitle}>{t(`office.field_conflicts.stale_kind.${a.kind}`)}</span>
                </span>
                <span className={styles.rowLine} data-testid="field-conflict-stale-line">
                  {a.roomName === null ? '' : `${a.roomName} · `}
                  {made !== null && current !== null
                    ? t('office.field_conflicts.stale_line', { made, current })
                    : t('office.field_conflicts.stale_line_unnamed')}
                </span>
                {a.note === null ? null : (
                  <span className={styles.quote}>{t('office.field_conflicts.quote', { note: a.note })}</span>
                )}
                <span className={styles.rowLine}>
                  {a.madeBy === null
                    ? t('office.field_conflicts.stale_at', { time: time(a.madeAt) })
                    : t('office.field_conflicts.stale_by', { name: a.madeBy, time: time(a.madeAt) })}
                </span>
                {view.canResolve ? (
                  <span className={styles.actions}>
                    <button
                      type="button"
                      className={styles.button}
                      data-testid="field-conflict-resolve"
                      disabled={s.busyId !== null}
                      onClick={() => onResolve(a)}
                    >
                      <Icon name="check" size={16} />
                      {t('office.field_conflicts.mark_resolved')}
                    </button>
                  </span>
                ) : null}
                {s.error?.id === a.id ? (
                  <span className={styles.error} role="alert">
                    {t(s.error.message)}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {photo === null ? null : (
        <button
          type="button"
          className={styles.photoFull}
          data-testid="field-conflict-photo-full"
          onClick={() => setPhoto(null)}
        >
          <img src={photo} alt="" />
        </button>
      )}
    </div>
  );
}
