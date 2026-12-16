'use client';
// EZD-1207 (S18 Compare "Opens side-by-side view of options A/B/C on the same angle; tap one to select it";
// AC-EZD-1207-4; vault/build/assumptions/EZD-1207.md Settled "Compare"): a full-screen sheet of one option group's
// options side by side on one angle (compareColumns): each column that option's render from that angle, or its 400 px
// snapshot with "No rendering for this option", and the letter and name under it. Tapping a column chooses that option
// and closes the sheet; after approval the columns are read-only. Escape and Close close it.
// EZD-2126 (a11y audit 2026-12-11 A9; AC-EZD-2126-2, AC-EZD-2126-3): the sheet is built on InlineDialog, so Tab and
// Shift+Tab stay inside it, Escape closes it and focus goes back to Compare. The dialog code is downloaded when the
// sheet is first opened (client-parts.ts), to keep it out of the page's first load; for that moment, and if the
// download fails, the sheet is drawn as it was before (same look, Escape and Close close it).
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../icon/Icon';
import { useT } from '../../lib/messages';
import {
  compareColumns,
  type ClientOption,
  type ClientOptionGroup,
  type ClientRenderView,
  type GallerySlide,
} from './client-page-model';
import { inlineDialogModule } from './client-parts';
import styles from './CompareSheet.module.css';

export function CompareSheet({
  renders,
  group,
  current,
  chosen,
  locked,
  onClose,
  onChoose,
}: {
  renders: readonly ClientRenderView[];
  group: ClientOptionGroup;
  current: GallerySlide | undefined;
  chosen: string | null;
  locked: boolean;
  onClose: () => void;
  onChoose: (option: ClientOption) => void;
}) {
  const t = useT();
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  const [dialog, setDialog] = useState(() => inlineDialogModule.peek());
  const [failed, setFailed] = useState(false);
  const { columns } = compareColumns(renders, group, current);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    if (dialog !== undefined) return;
    let live = true;
    inlineDialogModule.load().then(
      (m) => {
        if (live) setDialog(m);
      },
      () => {
        if (live) setFailed(true);
      },
    );
    // The plain sheet's own Escape; the dialog has its own.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      live = false;
      window.removeEventListener('keydown', onKey);
    };
  }, [dialog]);
  // Focus stays on Compare until the dialog takes it (so the dialog can give it back); without the dialog it goes
  // to Close, as before.
  useEffect(() => {
    if (failed) closeRef.current?.focus();
  }, [failed]);
  const title = t('client.compare_title', { group: group.name });
  const body = (
    <>
      <div className={styles.head}>
        <h2 className={styles.title}>{title}</h2>
        <button
          ref={closeRef}
          type="button"
          className={styles.close}
          aria-label={t('client.compare_close')}
          onClick={onClose}
        >
          <Icon name="close" size={20} />
        </button>
      </div>
      <div className={styles.columns}>
        {columns.map(({ option, render }) => {
          const picture = render?.src ?? option.thumb;
          return (
            <button
              key={option.optionId}
              type="button"
              className={styles.column}
              aria-pressed={option.optionId === chosen}
              disabled={locked}
              onClick={() => onChoose(option)}
              data-testid={`client-compare-${option.label}`}
              data-render-id={render?.id}
            >
              {picture ? (
                // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link
                <img
                  className={styles.picture}
                  src={picture}
                  alt={t('client.option_picture', { label: option.label, name: option.name })}
                  width={render ? 1600 : 400}
                  height={render ? 1200 : 300}
                  decoding="async"
                />
              ) : (
                <span className={styles.picture} aria-hidden="true" />
              )}
              {render === null ? <span className={styles.none}>{t('client.option_no_render')}</span> : null}
              <span className={styles.caption}>
                <span className={styles.label}>{option.label}</span> {option.name}
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
  if (dialog !== undefined) {
    return (
      <dialog.InlineDialog
        onClose={onClose}
        className={styles.sheet}
        aria-label={title}
        aria-labelledby={undefined}
        data-testid="client-compare-sheet"
      >
        {body}
      </dialog.InlineDialog>
    );
  }
  return (
    <div className={styles.sheet} role="dialog" aria-modal="true" aria-label={title} data-testid="client-compare-sheet">
      {body}
    </div>
  );
}
