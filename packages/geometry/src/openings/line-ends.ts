// EZD-204a (vault/plans/EZD-204a.md Decided "isVerticalLine / leftEndIsLow"): which end of a wall line is the left
// end. EZD-650: in their own module so the editor's first load (door symbol, offsets, drawing list) does not carry the
// new-opening code of ./opening.ts (CLAUDE.md rule 11); ./opening.ts re-exports them.
import type { Point } from '../schema';
import { coordsEqual } from '../tolerance';
import type { WallLine } from '../walls/wall';

export function isVerticalLine(line: WallLine): boolean {
  return coordsEqual(line.start.x, line.end.x);
}

export function leftEndIsLow(d: Point, vertical: boolean): boolean {
  return vertical ? d.y < 0 : d.x > 0;
}
