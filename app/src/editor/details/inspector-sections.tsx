'use client';
// EZD-801 (S10 Layout "Inspector: ... Keynotes, Steps"; S10 Controls Keynotes "+ Add" "Numbers sequential", Keynote
// row, Steps list row "Prints with detail", Add step; board S10Detail; vault/build/assumptions/EZD-801.md Settled "How
// the detail canvas draws": the inspector is a slot registry): the detail inspector's sections below Title, Scale and
// Sheet, in order. A later ticket (warnings, parts) adds its section here; DetailInspector.tsx draws them in this
// order. Each field saves the detail on commit (blur or Enter), one undo step each; without `edit` it is read-only.
// EZD-805 (Settled "Keynotes number 1…n and renumber after a delete"): a keynote row's delete button removes it and
// its bubble; the rest renumber.
import { useState, type KeyboardEvent, type ReactElement } from 'react';
import { withoutKeynote, type DetailData } from '@ezdraft/geometry';
import { Icon } from '../../components/icon/Icon';
import { useT } from '../../lib/messages';
import { withKeynoteText, withNewKeynote, withNewStep, withStepText } from './detail-model';
import styles from './DetailEditor.module.css';

export const commitOnEnter = (e: KeyboardEvent<HTMLInputElement>) => {
  if (e.key === 'Enter') e.currentTarget.blur();
};

export type InspectorSectionProps = {
  detail: DetailData;
  /** Saves the detail; absent in view only. */
  edit?: (next: DetailData) => void;
};

function Keynotes({ detail, edit }: InspectorSectionProps) {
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
          <li key={k.id} className={styles.keynoteRow}>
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
