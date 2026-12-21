// EZD-3084 (2.5D build spec "Geometry and height rules > Stacked symbols on flattened sheets", rules 1 to 4; audit
// row "Stacked-symbol offset at 10\" with leaders"): where a sheet draws the wall-hosted symbols of one wall so no two
// centers are closer than 10" along the wall. Offsets are model inches from the wall's start along its inside-face
// line (EZD-3015 frame). A symbol that moves gets a leader from its true offset. The input and the model never change;
// only the drawn offset does. Choices the spec leaves open are in vault/build/assumptions/EZD-3084.md.
import { COMPARISON_TOLERANCE_IN } from '../tolerance';

/** The minimum spacing between drawn symbol centers along a wall, in model inches (spec rule 2). */
export const STACKED_SYMBOL_SPACING_IN = 10;

/** One wall-hosted symbol shown on a sheet: its id and its true offset from the wall's start. */
export interface WallSymbolPlacement {
  readonly id: string;
  readonly offset: number;
}

/** A leader along the wall from the symbol's true offset to where it is drawn. */
export interface StackedSymbolLeader {
  readonly from: number;
  readonly to: number;
}

/** Where a symbol is drawn: its true offset, its drawn offset, and a leader when the two differ. */
export interface StackedSymbolPlacement {
  readonly id: string;
  readonly offset: number;
  readonly drawnOffset: number;
  readonly leader: StackedSymbolLeader | null;
}

const tol = COMPARISON_TOLERANCE_IN;

const byOffsetThenId = (a: WallSymbolPlacement, b: WallSymbolPlacement): number =>
  a.offset !== b.offset ? a.offset - b.offset : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

/**
 * Spaces one wall's symbols 10" apart. Sorted by offset (ties by id); a symbol whose center is closer than 10" to the
 * previous symbol's drawn center moves to exactly 10" past it. If a drawn offset would pass the wall's inside end
 * (insideLength), the symbols shift back toward the wall's start, still 10" apart, so the last sits at the inside end.
 * The result is in that sorted order, so the same symbols in any input order give the same result.
 */
export function stackedSymbolOffsets(
  symbols: readonly WallSymbolPlacement[],
  insideLength: number,
): StackedSymbolPlacement[] {
  const sorted = [...symbols].sort(byOffsetThenId);
  const drawn = sorted.map((s) => s.offset);
  for (let i = 1; i < drawn.length; i++) {
    const min = drawn[i - 1] + STACKED_SYMBOL_SPACING_IN;
    if (drawn[i] < min - tol) drawn[i] = min;
  }
  const last = drawn.length - 1;
  if (last >= 0 && drawn[last] > insideLength + tol && drawn[last] > sorted[last].offset + tol) {
    drawn[last] = Math.max(insideLength, sorted[last].offset);
    for (let i = last - 1; i >= 0; i--) {
      const max = drawn[i + 1] - STACKED_SYMBOL_SPACING_IN;
      if (drawn[i] > max + tol) drawn[i] = max;
    }
  }
  return sorted.map((s, i) => {
    const moved = Math.abs(drawn[i] - s.offset) > tol;
    return {
      id: s.id,
      offset: s.offset,
      drawnOffset: moved ? drawn[i] : s.offset,
      leader: moved ? { from: s.offset, to: drawn[i] } : null,
    };
  });
}
