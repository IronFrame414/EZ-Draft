'use client';
// EZD-801 (S10 Layout "Inspector: ... Keynotes, Steps"; S10 Controls Keynotes "+ Add" "Numbers sequential", Keynote
// row, Steps list row "Prints with detail", Add step; board S10Detail; vault/build/assumptions/EZD-801.md Settled "How
// the detail canvas draws": the inspector is a slot registry): the detail inspector's sections below Title, Scale and
// Sheet, in order. A later ticket (warnings, parts) adds its section here; DetailInspector.tsx draws them in this
// order. Each field saves the detail on commit (blur or Enter), one undo step each; without `edit` it is read-only.
// EZD-805 (Settled "Keynotes number 1…n and renumber after a delete"): a keynote row's delete button removes it and
// its bubble; the rest renumber.
// EZD-809 (S10 Layout "Inspector: ... Sheet, warning, Keynotes"; S10 Controls Warning row with fix link "Fix link
// applies the suggested change"; board S10Detail warning card; Settled "The three checks", "Fix link and warning
// text", "leader_snap_tolerance defaults to Not set"): the Warnings section, first. One amber row per legibility
// warning; the empty-space row has its "Snap to ..." fix; while the Defaults row is Not set it reads "Leader check is
// off until set" with the "Set in Defaults" link. The row a marker or the status bar count opened is marked and
// scrolled to.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { formatDetailLength, withoutKeynote, type DetailData } from '@ezdraft/geometry';
import { Icon } from '../../components/icon/Icon';
import { SetInDefaults } from '../../components/settings/defaults/SetInDefaults';
import { useT } from '../../lib/messages';
import {
  NO_LEGIBILITY,
  snapLeader,
  warningTitle,
  type Legibility,
  type LegibilityWarning,
} from './detail-legibility';
import { withKeynoteText, withNewKeynote, withNewStep, withStepText } from './detail-model';
import styles from './DetailEditor.module.css';

export const commitOnEnter = (e: KeyboardEvent<HTMLInputElement>) => {
  if (e.key === 'Enter') e.currentTarget.blur();
};

export type InspectorSectionProps = {
  detail: DetailData;
  /** Saves the detail; absent in view only. */
  edit?: (next: DetailData) => void;
  /** EZD-809: the detail's legibility warnings, and the one opened from a canvas marker or the status bar count. */
  legibility?: Legibility;
  openWarning?: { id: string } | null;
  /** EZD-809: the viewer holds Settings → Defaults ("Set in Defaults" is a link; otherwise a line to ask). */
  canManageDefaults?: boolean;
  /** EZD-809: the Defaults' detail dimension rounding, in inches (the warning's distance reads to it). */
  rounding?: number;
  /** EZD-2115 (S10 Keynote bubble click "Selects the keynote and highlights its row"): the canvas selection. */
  selection?: readonly string[];
};

/** The board's warning triangle. */
export function WarningIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M12 3.5 2.5 20h19L12 3.5Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path d="M12 10v5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="12" cy="17.6" r="1.1" fill="currentColor" />
    </svg>
  );
}

function WarningRow({
  detail,
  edit,
  warning: w,
  open,
  rounding,
}: {
  detail: DetailData;
  edit?: (next: DetailData) => void;
  warning: LegibilityWarning;
  open: { id: string } | null;
  rounding?: number;
}) {
  const t = useT();
  const ref = useRef<HTMLLIElement>(null);
  const isOpen = open?.id === w.id;
  // Each opening (a new `open` object, even for the same warning) brings the row into view and focus.
  useEffect(() => {
    if (!isOpen) return;
    ref.current?.scrollIntoView?.({ block: 'nearest' });
    ref.current?.focus({ preventScroll: true });
  }, [isOpen, open]);
  const title = warningTitle(w);
  const fixed = edit !== undefined && w.kind === 'empty' && w.fix !== null ? w.fix : null;
  return (
    <li
      ref={ref}
      tabIndex={-1}
      className={isOpen ? `${styles.warning} ${styles.warningOpen}` : styles.warning}
      data-testid="detail-warning"
      data-warning={w.kind}
      data-open={isOpen ? '' : undefined}
    >
      <span className={styles.warningIcon}>
        <WarningIcon />
      </span>
      <span className={styles.warningText}>
        <span className={styles.warningTitle}>{t(title.key, title.params)}</span>
        {w.kind === 'empty' && w.distance !== null ? (
          <span>
            {t('office.detail.warning.empty_distance', {
              distance: formatDetailLength(w.distance, rounding),
            })}
          </span>
        ) : null}
        {fixed !== null ? (
          <button
            type="button"
            className={styles.warningFix}
            data-testid="detail-warning-fix"
            onClick={() => {
              const next = snapLeader(detail, w);
              if (next !== null) edit?.(next);
            }}
          >
            {fixed.partName === null
              ? t('office.detail.warning.snap_line')
              : t('office.detail.warning.snap_part', { name: fixed.partName })}
          </button>
        ) : null}
      </span>
    </li>
  );
}

function Warnings({
  detail,
  edit,
  legibility = NO_LEGIBILITY,
  openWarning = null,
  canManageDefaults = false,
  rounding,
}: InspectorSectionProps) {
  const t = useT();
  if (!legibility.leaderCheckOff && legibility.warnings.length === 0) return null;
  return (
    <section
      className={styles.warnings}
      aria-label={t('office.detail.status.warnings')}
      data-testid="detail-warnings"
    >
      {legibility.warnings.length > 0 ? (
        <ul className={styles.warningRows}>
          {legibility.warnings.map((w) => (
            <WarningRow
              key={w.id}
              detail={detail}
              edit={edit}
              warning={w}
              open={openWarning}
              rounding={rounding}
            />
          ))}
        </ul>
      ) : null}
      {legibility.leaderCheckOff ? (
        <p className={styles.warningOff} data-testid="detail-leader-check-off">
          {t('office.detail.warning.check_off')} <SetInDefaults canManage={canManageDefaults} />
        </p>
      ) : null}
    </section>
  );
}

function Keynotes({ detail, edit, selection = [] }: InspectorSectionProps) {
  const t = useT();
  const readOnly = edit === undefined;
  return (
    <section className={styles.inspSection} aria-label={t('office.detail.keynotes')}>
      <div className={styles.lblRow}>
        <span className={styles.sectionLabel}>{t('office.detail.keynotes')}</span>
        {readOnly ? null : (
          <button
            type="button"
            className={styles.addLink}
            onClick={() => edit?.(withNewKeynote(detail, crypto.randomUUID()))}
          >
            {t('office.detail.add_keynote')}
          </button>
        )}
      </div>
      <ol className={styles.rows} data-testid="detail-keynotes">
        {detail.keynotes.map((k) => (
          <li
            key={k.id}
            className={
              selection.includes(k.id)
                ? `${styles.keynoteRow} ${styles.keynoteRowOn}`
                : styles.keynoteRow
            }
            aria-current={selection.includes(k.id) ? 'true' : undefined}
          >
            <span className={styles.bubble} aria-hidden="true">
              {k.number}
            </span>
            <RowText
              value={k.text}
              label={t('office.detail.keynote_text', { n: k.number })}
              readOnly={readOnly}
              onCommit={(text) => edit?.(withKeynoteText(detail, k.id, text))}
            />
            {readOnly ? null : (
              <button
                type="button"
                className={styles.rowDelete}
                aria-label={t('office.detail.delete_keynote', { n: k.number })}
                onClick={() => edit?.(withoutKeynote(detail, k.id))}
              >
                <Icon name="close" size={14} />
              </button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

function Steps({ detail, edit }: InspectorSectionProps) {
  const t = useT();
  const readOnly = edit === undefined;
  return (
    <section className={styles.inspSection} aria-label={t('office.detail.steps')}>
      <div className={styles.lblRow}>
        <span className={styles.sectionLabel}>{t('office.detail.steps')}</span>
        <span className={styles.lblEnd}>{t('office.detail.prints_with_detail')}</span>
      </div>
      <ol className={styles.rows} data-testid="detail-steps">
        {detail.steps.map((s, i) => (
          <li key={s.id} className={styles.stepRow}>
            <span className={styles.stepNumber} aria-hidden="true">
              {i + 1}
            </span>
            <RowText
              value={s.text}
              label={t('office.detail.step_text', { n: i + 1 })}
              readOnly={readOnly}
              onCommit={(text) => edit?.(withStepText(detail, s.id, text))}
            />
          </li>
        ))}
      </ol>
      {readOnly ? null : (
        <button
          type="button"
          className={styles.linkButton}
          onClick={() => edit?.(withNewStep(detail, crypto.randomUUID()))}
        >
          {t('office.detail.add_step')}
        </button>
      )}
    </section>
  );
}

/** The sections in order. */
export const INSPECTOR_SECTIONS: readonly {
  id: string;
  Section: (p: InspectorSectionProps) => ReactElement | null;
}[] = [
  { id: 'warnings', Section: Warnings },
  { id: 'keynotes', Section: Keynotes },
  { id: 'steps', Section: Steps },
];

// A keynote or step text, saved when it loses focus (or on Enter) if it changed.
function RowText({
  value,
  label,
  readOnly,
  onCommit,
}: {
  value: string;
  label: string;
  readOnly: boolean;
  onCommit: (text: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setDraft(value);
  }
  return (
    <input
      className={styles.rowInput}
      value={draft}
      aria-label={label}
      readOnly={readOnly}
      maxLength={500}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== value) onCommit(draft);
      }}
      onKeyDown={commitOnEnter}
    />
  );
}
