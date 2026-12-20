// EZD-3067 (2.5D build spec "Behavior": "While a wall is being drawn, the hint bar shows the typed or measured length
// live"; AC-EZD-3067-2): the measured length in feet and inches to 1/8". formatLength draws halves or sixteenths, so
// the length is rounded half up to an eighth first (with formatLength's own float margin) and drawn in sixteenths,
// which reduces to eighths.
import { formatLength } from '@ezdraft/geometry';

const MARGIN_IN = 1e-6;

export function formatLiveLength(inches: number): string {
  const eighths = Math.floor((Math.max(0, inches) + MARGIN_IN) * 8 + 0.5);
  return formatLength(eighths / 8, 16);
}

// What the bar is told: the length in inches, or null when no segment is being drawn.
export type LiveLength = (listener: (inches: number | null) => void) => () => void;

// The typed text shown in place of the measured length: the open box's text in a length field, when not empty.
export function typedLiveText(
  open: boolean,
  kind: 'length' | 'angle' | undefined,
  text: string | undefined,
): string | null {
  if (!open || kind !== 'length' || text === undefined || text.trim() === '') return null;
  return text;
}
