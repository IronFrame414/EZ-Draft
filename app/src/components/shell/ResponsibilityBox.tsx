'use client';

// EZD-736 (Q-0209 "Before every PDF export and every permit issue the user ticks: 'I understand EZ Draft does not
// guarantee code compliance or acceptance by any building department. All responsibility for these drawings and
// calculations is mine.'"; assumptions EZD-736 Settled "The box starts unticked every time"; Q-0771 the responsibility
// tick box, no board, in the style of the nearest approved board): the tick box and its sentence. The caller holds the
// tick, so each export or issue starts it unticked, and passes the sentence from its own messages (the Sheets screen's
// or the Export menu's), so no page sends messages it does not show.
import type { ReactElement } from 'react';
import styles from './ResponsibilityBox.module.css';
import touch from '../../styles/touch.module.css';

export type ResponsibilityBoxProps = {
  /** The Q-0209 sentence. */
  readonly label: string;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
  readonly disabled?: boolean;
  readonly testId?: string;
};

export function ResponsibilityBox(props: ResponsibilityBoxProps): ReactElement {
  return (
    <label className={styles.box} data-testid={props.testId ?? 'responsibility-box'}>
      <input
        type="checkbox"
        // EZD-2132: the box keeps its drawn size and takes taps in a 44 px area on touch.
        className={`${styles.check} ${touch.hitArea}`}
        checked={props.checked}
        disabled={props.disabled}
        onChange={(e) => props.onChange(e.target.checked)}
      />
      <span className={styles.text}>{props.label}</span>
    </label>
  );
}
