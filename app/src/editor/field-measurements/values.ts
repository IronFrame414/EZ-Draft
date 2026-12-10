// EZD-1413 (board S21FieldMeasReview): a measured value as the board shows it: a wall's length or a span between two
// points in feet and inches (11' 9 1/2", 3' 6 7/8"), the width of an opening, cabinet or fixture in inches (36 1/4"),
// to 1/16".
import { DETAIL_DISPLAY_DENOMINATOR, formatLength } from '@ezdraft/geometry';
import type { FieldMeasurementView } from '../../lib/field-measurements/types';
import { inchesText } from './review-ui';

export function valueText(m: Pick<FieldMeasurementView, 'object'>, inches: number): string {
  if (!Number.isFinite(inches) || inches < 0) return '';
  return m.object.kind === 'wall' || m.object.kind === 'none'
    ? formatLength(inches, DETAIL_DISPLAY_DENOMINATOR)
    : inchesText(inches);
}
