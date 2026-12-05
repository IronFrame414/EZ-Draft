// EZD-2035 (Q-0914 "B"; AC-EZD-2035-1 "On the cabinet run elevation and on an elevation view of the Elevations sheet,
// the Detail callout tool draws a section line; a two-point line opens New detail with Cut from model chosen";
// vault/build/assumptions/EZD-2035.md): the Sheets screen's side of a section cut from an elevation view. The sheet
// worker draws each wall elevation inside `<g data-elevation-wall data-elevation-side data-elevation-level
// data-elevation-map>` (workers/sheet-job.ts elevationGroup), so a press on the sheet finds the elevation under it and
// turns a sheet point back into a distance along the wall and a height above the floor. Pure but for the DOM read.
import type { Point } from '@ezdraft/geometry';
import type { CalloutRequest } from '../../editor/details/detail-rail';

/** An elevation view on the sheet: its wall face, floor and paper-to-elevation map ("cx cy mx my k offset along"). */
export type SheetElevation = {
  wallId: string;
  side: 'left' | 'right';
  level: string;
  map: readonly number[];
};

function read(el: Element): SheetElevation | null {
  const wallId = el.getAttribute('data-elevation-wall');
  const side = el.getAttribute('data-elevation-side');
  const level = el.getAttribute('data-elevation-level');
  const map = (el.getAttribute('data-elevation-map') ?? '').split(' ').map(Number);
  if (wallId === null || level === null || (side !== 'left' && side !== 'right')) return null;
  if (map.length !== 7 || map.some((v) => !Number.isFinite(v)) || map[4] === 0 || map[6] === 0) return null;
  return { wallId, side, level, map };
}

/** The elevation view a press at (clientX, clientY) lands on: the group the target is in, else the one whose box holds it. */
export function elevationAt(
  root: ParentNode | null,
  target: EventTarget | null,
  clientX: number,
  clientY: number,
): SheetElevation | null {
  const el = (target as Element | null)?.closest?.('[data-elevation-wall]');
  if (el != null) return read(el);
  if (root === null) return null;
  for (const g of root.querySelectorAll('[data-elevation-wall]')) {
    const r = g.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom)
      return read(g);
  }
  return null;
}

/** A sheet point (paper inches) as the distance along the elevation's wall (`x`) and the height above the floor (`y`). */
export function elevationPoint(e: SheetElevation, paper: Point): Point {
  const [cx, cy, mx, my, k, offset, along] = e.map as [number, number, number, number, number, number, number];
  const x = (paper.x - cx) / k + mx;
  return { x: (x - offset) / along, y: Math.max(0, my - (paper.y - cy) / k) };
}

/** The New detail request of a section drawn from `from` to `to` on the elevation: vertical, at the press. */
export function elevationSectionRequest(e: SheetElevation, from: Point, to: Point): CalloutRequest {
  const a = elevationPoint(e, from);
  const b = elevationPoint(e, to);
  return {
    kind: 'section',
    points: [
      { x: a.x, y: a.y },
      { x: a.x, y: b.y },
    ],
    level: e.level,
    elevation: { wallId: e.wallId, side: e.side },
  };
}
