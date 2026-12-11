'use client';

// EZD-1413 (S21 Layout "Left panel list of pending measurements"; Controls "Measurement row | Selects it; plan zooms to
// the object. Shows room, object, field value, model value, difference, Foreman, time | Within tolerance: green;
// outside: amber", "Filter: Pending / Approved / Rejected | Default Pending"; States empty, stale; board
// S21FieldMeasReview left panel; vault/build/assumptions/EZD-1413.md Settled "Where the screen opens", "Board's
// Field-measure rooms card", "Stale"): the left panel part. The back arrow returns to the panel's tabs.
import Link from 'next/link';
import type { ReactElement } from 'react';
import { Icon } from '../../components/icon/Icon';
import { objectLabel } from '../../lib/field-measurements/label';
import {
  differenceOf,
  withinTolerance,
  type FieldMeasurementView,
  type MeasurementStatus,
} from '../../lib/field-measurements/types';
import { useT } from '../../lib/messages';
import { formatNotificationTime } from '../../lib/notifications/time';
import type { MessageKey } from '../../server/messages/catalog';
import { countOf, deltaText, selectedOf, shown, useReviewUi, type ReviewUi } from './review-ui';
import { valueText } from './values';
import styles from './FieldMeasurements.module.css';

export type PanelProps = {
  ui: ReviewUi;
  onClose: () => void;
  onRetry: () => void;
  /** Selects the measured object on the plan and brings it into view. */
  showObject: (objectId: string) => void;
  /** EZD-1414: the Field conflicts list's address (board S21 footnote "Conflicts (1)"); no link when not given. */
  conflictsHref?: string;
  now?: Date;
};

const FILTERS: readonly MeasurementStatus[] = ['pending', 'approved', 'rejected'];

const EMPTY: Record<MeasurementStatus, MessageKey> = {
  pending: 'office.field_measurements.empty',
  approved: 'office.field_measurements.empty_approved',
  rejected: 'office.field_measurements.empty_rejected',
};

export function FieldMeasurementsPanel({
  ui,
  onClose,
  onRetry,
  showObject,
  conflictsHref,
  now,
}: PanelProps): ReactElement {
  const t = useT();
  const s = useReviewUi(ui);
  const at = now ?? new Date();
  const time = (iso: string) => {
    const f = formatNotificationTime(iso, at);
    return t(f.key, f.params);
  };
  const selected = selectedOf(s);
  const view = s.load.kind === 'ready' ? s.load.view : null;

  const select = (m: FieldMeasurementView) => {
    ui.update({ selectedId: m.id, note: '', error: null });
    if (m.objectId !== null) showObject(m.objectId);
  };

  return (
    <div className={styles.panel} data-testid="field-measurements-panel">
      <div className={styles.panelHead}>
        <button
          type="button"
          className={styles.iconButton}
          aria-label={t('office.field_measurements.back')}
          data-testid="field-measurements-back"
          onClick={onClose}
        >
          <Icon name="arrow_back" size={18} />
        </button>
        <h2 className={styles.panelTitle}>{t('office.field_measurements.title')}</h2>
      </div>

      {s.load.kind === 'loading' ? (
        <p className={styles.note} role="status">
          {t('office.field_measurements.loading')}
        </p>
      ) : s.load.kind === 'failed' ? (
        <p className={styles.note} role="alert">
          {t('office.field_measurements.load_failed')}{' '}
          <button type="button" className={styles.link} onClick={onRetry}>
            {t('office.field_measurements.retry')}
          </button>
        </p>
      ) : view === null ? null : (
        <>
          <div className={styles.filters} role="group" aria-label={t('office.field_measurements.filter_label')}>
            {FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                className={styles.filter}
                aria-pressed={s.filter === f}
                data-testid={`field-measurements-filter-${f}`}
                onClick={() => ui.update({ filter: f, selectedId: null, note: '', error: null })}
              >
                {t(`office.field_measurements.filter.${f}` as MessageKey, { count: countOf(view, f) })}
              </button>
            ))}
          </div>

          <div className={styles.list}>
            {shown(view, s.filter).length === 0 ? (
              <p className={styles.note} data-testid="field-measurements-empty">
                {t(EMPTY[s.filter])}
              </p>
            ) : (
              shown(view, s.filter).map((m) => {
                const label = objectLabel(m.object);
                const within = withinTolerance(m, view.tolerance);
                return (
                  <button
                    key={m.id}
                    type="button"
                    className={styles.row}
                    aria-pressed={selected?.id === m.id}
                    data-testid="field-measurement-row"
                    data-id={m.id}
                    data-tolerance={within ? 'within' : 'outside'}
                    onClick={() => select(m)}
                  >
                    <span className={styles.rowTop}>
                      <span className={within ? styles.dotGreen : styles.dotAmber} aria-hidden="true" />
                      <span className={styles.rowTitle}>{t(label.key, label.params)}</span>
                      <span
                        className={within ? styles.pillGreen : styles.pillAmber}
                        data-testid="field-measurement-delta"
                      >
                        {deltaText(differenceOf(m))}
                      </span>
                    </span>
                    <span className={styles.rowLine}>
                      {m.roomName === null ? '' : `${m.roomName} · `}
                      <span data-testid="field-measurement-values">
                        {t('office.field_measurements.row_values', {
                          field: valueText(m, m.measured),
                          model: valueText(m, m.model),
                        })}
                      </span>
                    </span>
                    <span className={styles.rowLine}>
                      {m.submittedBy === null
                        ? time(m.submittedAt)
                        : t('office.field_measurements.row_by', { name: m.submittedBy, time: time(m.submittedAt) })}
                    </span>
                    {m.stale ? (
                      <span className={styles.rowStale} data-testid="field-measurement-stale">
                        <Icon name="history" size={14} />
                        {m.baseVersionNo === null
                          ? t('office.field_measurements.stale_row_unknown', { time: time(m.syncedAt ?? m.submittedAt) })
                          : t('office.field_measurements.stale_row', {
                              version: m.baseVersionNo,
                              time: time(m.syncedAt ?? m.submittedAt),
                            })}
                      </span>
                    ) : null}
                  </button>
                );
              })
            )}
          </div>

          {view.sentRooms.length === 0 ? null : (
            <div className={styles.rooms} data-testid="field-measure-rooms">
              <div className={styles.sectionLabel}>{t('office.field_measurements.rooms_title')}</div>
              {view.sentRooms.map((set) => (
                <div key={set.jobId} className={styles.roomCard}>
                  {set.rooms.map((r, i) => (
                    <div key={i} className={styles.roomLine}>
                      <span className={styles.roomName}>
                        {r.name === '' ? t('office.field_measurements.rooms_unnamed') : r.name}
                      </span>
                      <span className={styles.roomMeta}>
                        {t('office.field_measurements.rooms_walls', { count: r.walls })}
                      </span>
                    </div>
                  ))}
                  <a className={styles.link} href={set.href} data-testid="field-measure-rooms-open">
                    {t('office.field_measurements.rooms_open')}
                  </a>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      <p className={styles.footnote}>
        <Icon name="info" size={14} />
        {conflictsHref === undefined || view === null ? (
          t('office.field_measurements.conflicts_note')
        ) : (
          // EZD-1414 (board S21 "Flagged conflicts are listed separately under Conflicts (1)."): the link opens the
          // Field conflicts list; this screen closes first so the list takes the left panel alone.
          <span>
            {t('office.field_measurements.conflicts_note_lead')}{' '}
            <Link href={conflictsHref} onClick={onClose} data-testid="field-measurements-conflicts-link">
              {t('office.field_measurements.conflicts_link', { count: view.openConflicts ?? 0 })}
            </Link>
            .
          </span>
        )}
      </p>
    </div>
  );
}
