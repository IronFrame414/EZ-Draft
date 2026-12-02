'use client';
// EZD-801 (S10 Decision 10 "New detail opens a dialog with five start tiles (Blank, Cut from model, Parts, Underlay,
// Copy saved detail), plus Title and Scale, and a Create button"; S10 Title "Required"; S10 Scale "Set at creation";
// Q-0771 no board: built in the style of the board's inspector). What each start puts in the detail comes with its
// ticket (Cut from model EZD-811, Parts EZD-80x, Underlay, Copy EZD-814); each starts with an empty drawing here.
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { DETAIL_STARTS, type DetailScale, type DetailStart } from '@ezdraft/geometry';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import { BOARD_SCALES, scaleKey } from './detail-model';
import styles from './DetailEditor.module.css';

export function NewDetailDialog({
  onCreate,
  onCancel,
}: {
  onCreate: (o: { title: string; scale: DetailScale; start: DetailStart }) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const titleId = useId();
  const [start, setStart] = useState<DetailStart>('blank');
  const [title, setTitle] = useState('');
  const [scale, setScale] = useState<DetailScale>('nts');
  const [error, setError] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const name = title.trim();
    if (name === '') {
      setError(true);
      input.current?.focus();
      return;
    }
    onCreate({ title: name, scale, start });
  };
  return (
    <div className={styles.overlay}>
      <form
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={submit}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onCancel();
        }}
        noValidate
      >
        <h2 id={titleId} className={styles.dialogTitle}>
          {t('office.detail.new.title')}
        </h2>
        <div className={styles.tiles} role="radiogroup" aria-labelledby={titleId}>
          {DETAIL_STARTS.map((s) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={start === s}
              className={start === s ? `${styles.tile} ${styles.tileOn}` : styles.tile}
              onClick={() => setStart(s)}
            >
              {t(`office.detail.new.start.${s}` as MessageKey)}
            </button>
          ))}
        </div>
        <label className={styles.field}>
          <span className={styles.fieldLabel}>{t('office.detail.title')}</span>
          <input
            ref={input}
            className={styles.input}
            value={title}
            required
            maxLength={120}
            aria-invalid={error || undefined}
            data-testid="new-detail-title"
            onChange={(e) => {
              setTitle(e.target.value);
              if (error) setError(false);
            }}
          />
          {error ? (
            <span className={styles.fieldError} role="alert">
              {t('office.detail.title_required')}
            </span>
          ) : null}
        </label>
        <div className={styles.field}>
          <span className={styles.fieldLabel} id={`${titleId}-scale`}>
            {t('office.detail.scale')}
          </span>
          <div className={styles.segment} role="radiogroup" aria-labelledby={`${titleId}-scale`}>
            {BOARD_SCALES.map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={scale === s}
                className={scale === s ? `${styles.segBtn} ${styles.segBtnOn}` : styles.segBtn}
                onClick={() => setScale(s)}
              >
                {t(scaleKey(s))}
              </button>
            ))}
          </div>
        </div>
        <div className={styles.dialogFoot}>
          <button type="button" className={styles.secondary} onClick={onCancel}>
            {t('common.cancel')}
          </button>
          <button type="submit" className={styles.primary}>
            {t('office.detail.new.create')}
          </button>
        </div>
      </form>
    </div>
  );
}
