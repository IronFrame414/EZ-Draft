// EZD-511, EZD-510 (S05): the pick shapes of a ceiling's beam set and an ACT grid's start mark, moved out of
// selection/pick-index.ts by EZD-2227 (CLAUDE.md rule 11; AC-EZD-2227-2): the index loads this module on first need,
// when a beam set or an ACT grid is first indexed (as EZD-3013's hosted-device-pick.ts), so the ceiling layout code
// (geometry ceiling/beam-layout.ts and ceiling/act-grid.ts) stays out of the editor's first download.
import {
  actGridLayout,
  beamSetPickShape,
  type ActGridData,
  type PickShape,
  type Point,
  type RoomObject,
} from '@ezdraft/geometry';

export { beamSetPickShape };

// EZD-511: the box around the grid's start mark. The mark's place depends on the Defaults minimum border, which the
// index does not read, so the box holds the start at each of the three choices (1/4, 1/3, 1/2), plus `h` (6").
const ACT_SHARES = [1 / 4, 1 / 3, 1 / 2];
export function actStartPickShape(grid: ActGridData, room: RoomObject['data'], h: number): PickShape {
  const starts = ACT_SHARES.map((share) => actGridLayout(grid, room, share).start);
  const x0 = Math.min(...starts.map((p) => p.x)) - h;
  const x1 = Math.max(...starts.map((p) => p.x)) + h;
  const y0 = Math.min(...starts.map((p) => p.y)) - h;
  const y1 = Math.max(...starts.map((p) => p.y)) + h;
  const points: [Point, Point, Point, Point] = [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
  return { kind: 'quad', points, area: (x1 - x0) * (y1 - y0) };
}
