'use client';

// EZD-918 (S12 Controls Tool: Read codes "results shown as suggested tags to confirm. AI never edits silently";
// Decisions 3 "they show as dashed suggested tags and each needs Confirm"; S12 States "Loading: progress bar ... while
// reading ... codes"; Q-0781 no board for suggested tags, built in the style of the S12 tag list;
// vault/build/assumptions/EZD-918.md Settled "Where suggested tags live until Confirm" ("Confirm all" is not offered),
// "Wording for Josh to confirm"): the open file's Read codes state under its tags. Each suggestion has its own Confirm
// and Skip; nothing is a tag until Confirm.
import type { ReactElement } from 'react';
import { useT } from '../../lib/messages';
import type { ReadCodesState } from '../../lib/supplier/tags';
import type { MessageKey } from '../../server/messages/catalog';
import styles from './SupplierTags.module.css';

export function SuggestedTags({
  read,
  canDecide,
  busy,
  selectedIndex,
  notice,
  onSelect,
  onDecide,
}: {
  read: ReadCodesState;
  // Add markup, the lock and a connection: Confirm and Skip are on.
  canDecide: boolean;
  // The suggestion whose Confirm or Skip is being saved.
  busy: number | null;
  selectedIndex: number | null;
  notice: MessageKey | null;
  onSelect: (index: number) => void;
  onDecide: (index: number, decision: 'confirm' | 'skip') => void;
}): ReactElement | null {
  const t = useT();
  if (read.status === 'none') return null;
  if (read.status === 'running') {
    return (
      <section className={styles.suggested} data-testid="supplier-suggested" aria-busy="true">
        <p className={styles.suggestedNote} role="status" data-testid="supplier-reading-codes">
          {t('office.supplier.reading_codes')}
        </p>
        <progress className={styles.suggestedProgress} aria-label={t('office.supplier.reading_codes')} />
      </section>
    );
  }
  if (read.status === 'failed') {
    return (
      <section className={styles.suggested} data-testid="supplier-suggested">
        <p className={styles.suggestedError} role="alert" data-testid="supplier-read-codes-failed">
          {t('office.supplier.read_codes_failed')}
        </p>
      </section>
    );
  }
  if (read.found === 0) {
    return (
      <section className={styles.suggested} data-testid="supplier-suggested">
        <p className={styles.suggestedNote} role="status" data-testid="supplier-no-codes">
          {t('office.supplier.no_codes')}
        </p>
      </section>
    );
  }
  if (read.suggestions.length === 0) return null;
  return (
    <section className={styles.suggested} data-testid="supplier-suggested">
      <h3 className={styles.tagListTitle}>
        {t('office.supplier.suggestions_title', { n: read.suggestions.length })}
      </h3>
      {notice !== null ? (
        <p className={styles.suggestedError} role="alert" data-testid="supplier-suggestion-notice">
          {t(notice)}
        </p>
      ) : null}
      <ul className={styles.tagRows}>
        {read.suggestions.map((s) => (
          <li
            key={s.index}
            className={styles.suggestedRow}
            data-testid="supplier-suggestion-row"
            data-index={s.index}
            aria-current={s.index === selectedIndex ? 'true' : undefined}
          >
            <button
              type="button"
              className={styles.suggestedCode}
              data-testid="supplier-suggestion-select"
              onClick={() => onSelect(s.index)}
            >
              {t('office.supplier.suggested', { code: s.code })}
            </button>
            <button
              type="button"
              className={styles.suggestedConfirm}
              data-testid="supplier-suggestion-confirm"
              disabled={!canDecide || busy !== null}
              onClick={() => onDecide(s.index, 'confirm')}
            >
              {t('office.supplier.suggestion_confirm')}
            </button>
            <button
              type="button"
              className={styles.suggestedSkip}
              data-testid="supplier-suggestion-skip"
              disabled={!canDecide || busy !== null}
              onClick={() => onDecide(s.index, 'skip')}
            >
              {t('office.supplier.suggestion_skip')}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
