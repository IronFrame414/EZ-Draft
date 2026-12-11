'use client';

// EZD-1413 (S21 Layout "inspector with detail, photo and actions"; Controls "Photo | Opens the attached photo full
// size", "Approve | Updates the model with the field value; then lists every conflict the change creates | Edit lock",
// "Reject with note | Keeps the model value; note goes back to the Foreman's field pack | Note required", "Open in plan |
// Opens the object in the plan editor"; Permissions "Controls the user lacks are hidden"; Data shown; States; Validation
// "stale measurements show a warning and still allow Approve or Reject"; Decision 1 (one row at a time); board
// S21FieldMeasReview inspector; AC-EZD-1413-1, -2): the inspector part.
// - Approve and Reject show to a holder of Approve field measurements on a pending measurement; Approve also needs Edit
//   model (the change is saved under the edit lock) and is paused, with the reason, while the lock is not held.
// - After Approve the editor reopens on the saved model (`onApproved`) and the conflict list stays shown here.
import { useState, type ReactElement } from 'react';
import { Icon } from '../../components/icon/Icon';
import { objectLabel } from '../../lib/field-measurements/label';
import {
  differenceOf,
  withinTolerance,
  type ApproveConflictView,
  type FieldMeasurementView,
} from '../../lib/field-measurements/types';
import { useT } from '../../lib/messages';
import { formatNotificationTime } from '../../lib/notifications/time';
import type { MessageKey } from '../../server/messages/catalog';
import { decide, deltaText, inchesText, selectedOf, shown, useReviewUi, type Fetch, type ReviewUi } from './review-ui';
import { valueText } from './values';
import styles from './FieldMeasurements.module.css';

export type InspectorProps = {
  ui: ReviewUi;
  projectId: string;
  /** The viewer holds Edit model (Approve saves a model change). */
  canEditModel: boolean;
  /** May edit now: holding the edit lock on the working copy. */
  mayEdit: boolean;
  lockEpoch: () => number;
  /** Selects the object on the plan and closes the screen. */
  openInPlan: (objectId: string) => void;
  /** Reads the screen again and reopens the editor on the saved model. */
  onApproved: () => void;
  onRejected: () => void;
  fetchImpl?: Fetch;
  now?: Date;
};

const CORNER: Record<NonNullable<ApproveConflictView['corner']>, MessageKey> = {
  northeast: 'office.review.corner_northeast',
  northwest: 'office.review.corner_northwest',
  southeast: 'office.review.corner_southeast',
  southwest: 'office.review.corner_southwest',
};

function ConflictLines({ conflicts }: { conflicts: readonly ApproveConflictView[] }): ReactElement {
  const t = useT();
  return (
    <section className={styles.section} data-testid="field-measurement-conflicts">
      <div className={styles.sectionLabel}>
        {conflicts.length === 0
          ? t('office.field_measurements.approved_none')
          : t('office.field_measurements.approved_creates')}
      </div>
      <ul className={styles.conflicts}>
        {conflicts.map((c) => (
          <li
            key={`${c.kind}:${c.id}`}
            className={styles.conflict}
            data-testid="field-measurement-conflict"
            data-kind={c.kind}
            data-severity={c.severity}
          >
            <span className={c.severity === 'error' ? styles.conflictError : styles.conflictWarning}>
              <Icon name={c.severity === 'error' ? 'error' : 'report'} size={18} />
            </span>
            <span>
              {c.kind === 'gap'
                ? t('office.review.conflict_gap', {
                    gap: inchesText(c.inches),
                    corner: c.corner === undefined ? '' : t(CORNER[c.corner]),
                  })
                : t('office.review.conflict_offset', {
                    name:
                      c.opening === undefined
                        ? t('office.conflicts.object.other')
                        : t(`office.conflicts.object.${c.opening.kind}` as MessageKey, { number: c.opening.number }),
                    amount: inchesText(c.inches),
                  })}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function FieldMeasurementsInspector(p: InspectorProps): ReactElement | null {
  const t = useT();
  const s = useReviewUi(p.ui);
  const [photoOpen, setPhotoOpen] = useState(false);
  if (s.load.kind !== 'ready') return null;
  const view = s.load.view;
  const m: FieldMeasurementView | null = selectedOf(s);
  if (m === null) {
    return (
      <div className={styles.inspector} data-testid="field-measurements-inspector">
        <p className={styles.note}>{t('office.field_measurements.empty')}</p>
      </div>
    );
  }
  const at = p.now ?? new Date();
  const time = (iso: string) => {
    const f = formatNotificationTime(iso, at);
    return t(f.key, f.params);
  };
  const list = shown(view, s.filter);
  const index = list.findIndex((x) => x.id === m.id);
  const label = objectLabel(m.object);
  const name = t(label.key, label.params);
  const within = withinTolerance(m, view.tolerance);
  const pending = m.status === 'pending';
  const approvedHere = s.approved !== null && s.approved.id === m.id ? s.approved : null;
  const noteText = s.note.trim();

  const go = (to: number) => {
    const next = list[to];
    if (next !== undefined) p.ui.update({ selectedId: next.id, note: '', error: null });
  };

  const approve = async () => {
    p.ui.update({ busy: true, error: null });
    const r = await decide(p.projectId, m.id, { decision: 'approve', lockEpoch: p.lockEpoch() }, p.fetchImpl);
    if (!r.ok) {
      p.ui.update({ busy: false, error: r.message });
      return;
    }
    p.ui.update({
      busy: false,
      approved: { id: m.id, conflicts: r.answer.status === 'approved' ? r.answer.conflicts : [] },
      filter: 'approved',
      selectedId: m.id,
      note: '',
    });
    p.onApproved();
  };

  const reject = async () => {
    if (noteText === '') return;
    p.ui.update({ busy: true, error: null });
    const r = await decide(p.projectId, m.id, { decision: 'reject', note: noteText }, p.fetchImpl);
    if (!r.ok) {
      p.ui.update({ busy: false, error: r.message });
      return;
    }
    p.ui.update({ busy: false, note: '', filter: 'rejected', selectedId: m.id });
    p.onRejected();
  };

  return (
    <div className={styles.inspector} data-testid="field-measurements-inspector" data-id={m.id}>
      <div className={styles.inspectorHead}>
        <span className={styles.position}>
          {t(`office.field_measurements.position.${s.filter}` as MessageKey, {
            index: index + 1,
            count: list.length,
          })}
        </span>
        <span className={styles.spacer} />
        <button
          type="button"
          className={styles.iconButton}
          aria-label={t('office.field_measurements.previous')}
          disabled={index <= 0}
          onClick={() => go(index - 1)}
        >
          <Icon name="chevron_left" size={18} />
        </button>
        <button
          type="button"
          className={styles.iconButton}
          aria-label={t('office.field_measurements.next')}
          disabled={index < 0 || index >= list.length - 1}
          onClick={() => go(index + 1)}
        >
          <Icon name="chevron_right" size={18} />
        </button>
      </div>

      <div className={styles.titleRow}>
        <h2 className={styles.inspectorTitle} data-testid="field-measurement-object">
          {name}
        </h2>
        <span className={styles.statusPill} data-status={m.status} data-testid="field-measurement-status">
          {t(`office.field_measurements.status.${m.status}` as MessageKey)}
        </span>
      </div>
      {m.roomName === null ? null : <p className={styles.sub}>{m.roomName}</p>}

      <div className={styles.values}>
        <div className={styles.valueBox} data-kind="field">
          <span className={styles.valueLabel}>{t('office.field_measurements.field')}</span>
          <span className={styles.value} data-testid="field-measurement-field">
            {valueText(m, m.measured)}
          </span>
        </div>
        <div className={styles.valueBox} data-kind="model">
          <span className={styles.valueLabel}>{t('office.field_measurements.model')}</span>
          <span className={styles.value} data-testid="field-measurement-model">
            {valueText(m, m.model)}
          </span>
        </div>
        <div className={styles.valueBox} data-kind={within ? 'within' : 'outside'}>
          <span className={styles.valueLabel}>{t('office.field_measurements.difference')}</span>
          <span className={styles.value} data-testid="field-measurement-difference">
            {deltaText(differenceOf(m))}
          </span>
        </div>
      </div>

      {within ? null : (
        <p className={styles.warning} data-testid="field-measurement-outside">
          <Icon name="info" size={16} />
          {t('office.field_measurements.outside', { tolerance: inchesText(view.tolerance) })}
        </p>
      )}
      {m.stale ? (
        <p className={styles.warning} data-testid="field-measurement-stale-warning">
          <Icon name="history" size={16} />
          {t('office.field_measurements.stale_warning')}
        </p>
      ) : null}

      <dl className={styles.facts}>
        <dt>{t('office.field_measurements.sent_by')}</dt>
        <dd data-testid="field-measurement-sent-by">{m.submittedBy ?? '—'}</dd>
        <dt>{t('office.field_measurements.sent')}</dt>
        <dd>{time(m.submittedAt)}</dd>
        <dt>{t('office.field_measurements.viewing')}</dt>
        <dd>
          {m.baseVersionNo === null
            ? t('office.field_measurements.working_copy')
            : m.stale
              ? t('office.field_measurements.version', { version: m.baseVersionNo })
              : t('office.field_measurements.version_current', { version: m.baseVersionNo })}
        </dd>
      </dl>

      {m.photoUrl === null && m.note === null ? null : (
        <div className={styles.noteBlock}>
          {m.photoUrl === null ? null : (
            <button
              type="button"
              className={styles.thumb}
              aria-label={t('office.field_measurements.photo')}
              data-testid="field-measurement-photo"
              onClick={() => setPhotoOpen(true)}
            >
              <img src={m.photoUrl} alt="" className={styles.thumbImage} />
              <Icon name="open_in_full" size={14} />
            </button>
          )}
          {m.note === null ? null : (
            <div>
              <div className={styles.valueLabel}>{t('office.field_measurements.foreman_note')}</div>
              <p className={styles.quote} data-testid="field-measurement-note">
                {t('office.field_measurements.quote', { note: m.note })}
              </p>
            </div>
          )}
        </div>
      )}
      {photoOpen && m.photoUrl !== null ? (
        <button
          type="button"
          className={styles.photoFull}
          data-testid="field-measurement-photo-full"
          aria-label={t('office.field_measurements.photo')}
          onClick={() => setPhotoOpen(false)}
        >
          <img src={m.photoUrl} alt="" />
        </button>
      ) : null}

      {m.decision === null ? null : (
        <p className={styles.sub} data-testid="field-measurement-decision">
          {m.decision.reviewer === null
            ? t(`office.field_measurements.decided_${m.status === 'rejected' ? 'rejected' : 'approved'}_at` as MessageKey, {
                time: time(m.decision.decidedAt),
              })
            : t(`office.field_measurements.decided_${m.status === 'rejected' ? 'rejected' : 'approved'}` as MessageKey, {
                name: m.decision.reviewer,
                time: time(m.decision.decidedAt),
              })}
          {m.decision.note === null ? null : (
            <>
              <br />
              {t('office.field_measurements.quote', { note: m.decision.note })}
            </>
          )}
        </p>
      )}

      {approvedHere === null ? null : <ConflictLines conflicts={approvedHere.conflicts} />}

      {pending && view.canDecide ? (
        <>
          <section className={styles.section}>
            <div className={styles.sectionLabel}>{t('office.field_measurements.if_approved')}</div>
            <p className={styles.sub}>
              {t('office.field_measurements.if_approved_text', { object: name, value: valueText(m, m.measured) })}
            </p>
          </section>
          <div className={styles.actions}>
            <label className={styles.noteField}>
              <span className={styles.valueLabel}>{t('office.field_measurements.note_label')}</span>
              <span className={styles.hint}>{t('office.field_measurements.note_hint')}</span>
              <textarea
                className={styles.textarea}
                data-testid="field-measurement-reject-note"
                placeholder={t('office.field_measurements.note_placeholder')}
                maxLength={1000}
                value={s.note}
                onChange={(e) => p.ui.update({ note: e.target.value })}
              />
            </label>
            {s.error === null ? null : (
              <p className={styles.error} role="alert" data-testid="field-measurement-error">
                {t(s.error)}
              </p>
            )}
            {p.canEditModel && !p.mayEdit ? (
              <p className={styles.hint} data-testid="field-measurement-needs-lock">
                {t('office.field_measurements.approve_needs_lock')}
              </p>
            ) : null}
            <div className={styles.buttons}>
              <button
                type="button"
                className={styles.secondary}
                data-testid="field-measurement-reject"
                disabled={s.busy || noteText === ''}
                onClick={() => void reject()}
              >
                <Icon name="close" size={18} />
                {t('office.field_measurements.reject')}
              </button>
              {p.canEditModel ? (
                <button
                  type="button"
                  className={styles.primary}
                  data-testid="field-measurement-approve"
                  disabled={s.busy || !p.mayEdit || m.object.kind === 'none'}
                  onClick={() => void approve()}
                >
                  <Icon name="check" size={18} />
                  {t('office.field_measurements.approve')}
                </button>
              ) : null}
            </div>
          </div>
        </>
      ) : null}

      {m.objectId === null || m.object.kind === 'none' ? null : (
        <button
          type="button"
          className={styles.link}
          data-testid="field-measurement-open-in-plan"
          onClick={() => p.openInPlan(m.objectId as string)}
        >
          <Icon name="open_in_full" size={14} />
          {t('office.field_measurements.open_in_plan')}
        </button>
      )}
    </div>
  );
}
