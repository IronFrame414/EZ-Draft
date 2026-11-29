// EZD-1919: the in-place text box (EZD-216; Q-0683 (a); Q-0687 (b)) the Text and Dimension tools open. `seq`
// changes on each open, so the box mounts fresh.
import type { Point } from '@ezdraft/geometry';
import type { DrawingCore, TextTarget } from './core';

export function openBox(
  c: DrawingCore,
  target: TextTarget,
  at: Point,
  initial: string,
  multiline: boolean,
): void {
  c.textTarget = target;
  c.textSeq += 1;
  c.setUi({ textBox: { at, initial, multiline, seq: c.textSeq } });
}

export function closeBox(c: DrawingCore): void {
  c.textTarget = null;
  if ((c.ui.textBox ?? null) !== null) c.setUi({ textBox: null });
}
