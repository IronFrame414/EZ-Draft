'use client';
// EZD-905 (S11 "Paper-space layout selector": "Shows DXF layouts (sheets) as drawn"; vault/build/assumptions/EZD-905.md
// Settled "Where the selector is", "As drawn layouts and viewports"): a select at the top of the canvas listing
// Model, then each paper-space layout by the name the file gives it, in tab order. Model is the default. Each option
// carries its layout's entity count (data-count) for tests; no count is shown.
import type { ReactElement } from 'react';
import { useT } from '../../lib/messages';
import styles from './LayoutSelect.module.css';

export type LayoutChoice = { space: number; name: string; count: number };

export function LayoutSelect(props: {
  choices: LayoutChoice[];
  space: number;
  onChange(space: number): void;
}): ReactElement | null {
  const t = useT();
  const { choices, space, onChange } = props;
  // Only a file with at least one layout has anything to choose.
  if (choices.length < 2) return null;
  return (
    <div className={styles.row}>
      <select
        className={styles.select}
        data-testid="reference-layout"
        aria-label={t('office.reference.layout')}
        value={space}
        onChange={(e) => onChange(Number(e.currentTarget.value))}
      >
        {choices.map((c) => (
          <option key={c.space} value={c.space} data-count={c.count}>
            {c.space === 0 ? t('office.reference.layout_model') : c.name}
          </option>
        ))}
      </select>
    </div>
  );
}
