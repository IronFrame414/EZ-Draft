'use client';
// EZD-1022 (Q-0776; vault/build/assumptions/EZD-1022.md Settled "Floor-to-floor height storage", "Wording for Josh";
// Open "Where the floor-to-floor height is typed"): the open floor's floor-to-floor height, typed in the Q-0561 length
// formats in the Floor control's place. It opens on the typed height in 1/16" (empty when none, placeholder "Tallest
// wall"). Enter commits, or keeps the field open with the length field's own message; a blur commits a good entry and
// drops a refused one; Escape leaves it; an empty field clears the height.
import { formatLength, parseLength } from '@ezdraft/geometry';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { useT } from '../../lib/messages';
import type { ModelStore } from '../model/model-store';
import { floorHeightChange } from './floor-height';
import { floorHeightToNext } from './floors';
import styles from './FloorSwitcher.module.css';

export function FloorHeightField({
  store,
  floorId,
  onClose,
}: {
  store: ModelStore;
  floorId: string;
  onClose: () => void;
}): ReactElement {
  const t = useT();
  const [draft, setDraft] = useState(() => {
    const h = floorHeightToNext(store.getState().objects, floorId);
    return h === null ? '' : formatLength(h, 16);
  });
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  // The field's blur after Enter or Escape ends nothing more.
  const done = useRef(false);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  const close = () => {
    done.current = true;
    onClose();
  };
  const end = (commit: boolean, keepOnRefusal: boolean) => {
    if (done.current) return;
    if (!commit) return close();
    const text = draft.trim();
    let inches: number | null = null;
    if (text !== '') {
      const r = parseLength(text, 'other');
      if (!r.ok) return keepOnRefusal ? setError(t(r.messageKey)) : close();
      inches = r.inches;
    }
    close();
    const change = floorHeightChange(store.getState().objects, floorId, inches);
    if (change !== null) store.applyEdit([change]);
  };

  return (
    <span className={styles.heightField}>
      <input
        ref={ref}
        type="text"
        className={styles.input}
        data-testid="floor-height-input"
        aria-label={t('office.floors.height')}
        aria-invalid={error !== null ? true : undefined}
        aria-describedby={error !== null ? 'floor-height-error' : undefined}
        placeholder={t('office.floors.height_placeholder')}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          setError(null);
        }}
        onBlur={() => end(true, false)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            end(true, true);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            end(false, false);
          }
        }}
      />
      {error !== null ? (
        <span id="floor-height-error" role="alert" className={styles.heightError} data-testid="floor-height-error">
          {error}
        </span>
      ) : null}
    </span>
  );
}
