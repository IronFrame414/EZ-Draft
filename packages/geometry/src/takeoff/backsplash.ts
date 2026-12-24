// EZD-3102 (2.5D build spec "Takeoff > Finish and fixture quantities": "Backsplash: counter length x the height from
// counter to wall cabinet bottom, or to a set height where there is no wall cabinet, less window area"; "Cabinet
// heights" rules 1, 3 and 6; AC-EZD-3102-1 to -4; vault/build/assumptions/EZD-3102.md): the backsplash band on each wall
// face that has a counter. Along each counter-bearing member hosted on the face (EZD-3017 cabinetHasCounter; a member
// the scope counts), the band runs from the counter top (its box height + 1 1/2") up to the bottom of the wall cabinet
// above that stretch (its top less its box height, the lowest when two overlap), or to the set height above the
// counter where none is; the part of any non-demo window inside the band is taken off. Island and peninsula members
// are hosted on their run, never on a wall, so they have none. Pure: no DOM, no Node API.
import {
  cabinetHasCounter,
  counterTopHeight,
  hostedCabinetHeights,
  wallCabinetSpan,
} from '../cabinets/heights';
import { cabinetsOnWall } from '../cabinets/hosting';
import type { CabinetHostSide, ModelObject } from '../schema';

// The set height above the counter where no wall cabinet is above: the gap the spec's own defaults give, a wall
// cabinet top of 84" less a 30" box less a 36" counter top (assumptions/EZD-3102.md; Defaults "Backsplash height").
export const BACKSPLASH_SET_HEIGHT_IN = 18;

type Wall = Extract<ModelObject, { type: 'wall' }>;

export type BacksplashFace = {
  wall: Wall;
  side: CabinetHostSide;
  // The band's area less windows, square inches.
  areaSqIn: number;
  // The counter-bearing members along the face, nearest the wall's start first.
  memberIds: string[];
  // The middle of the first counter stretch, inches from the wall's start, and that member's depth: where the line's
  // room is read.
  at: number;
  depth: number;
};

const lower = (s: string) => s.toLowerCase();

export function backsplashFaces(
  objects: readonly ModelObject[],
  counted: (o: { data: { status: string } }) => boolean,
  setHeightIn: number = BACKSPLASH_SET_HEIGHT_IN,
): BacksplashFace[] {
  const out: BacksplashFace[] = [];
  const windows = objects.filter(
    (o): o is Extract<ModelObject, { type: 'opening' }> =>
      o.type === 'opening' &&
      o.data.status !== 'demo' &&
      o.data.attributes.kind === 'window' &&
      o.data.geometry.hostWallId != null &&
      typeof o.data.geometry.offset === 'number',
  );
  for (const wall of objects) {
    if (wall.type !== 'wall' || wall.data.status === 'demo') continue;
    for (const side of ['left', 'right'] as const) {
      const onFace = cabinetsOnWall(objects, wall.id, side);
      // Wall cabinets that stand on the face (not Demo, in either scope: they bound the band where they hang).
      const uppers = onFace
        .filter((c) => c.group === 'wall' && c.cabinet.data.status !== 'demo')
        .map((c) => ({
          start: c.offset,
          end: c.offset + c.cabinet.data.attributes.width,
          bottom: wallCabinetSpan(c.cabinet, wall).bottom,
        }));
      const wins = windows
        .filter((w) => lower(w.data.geometry.hostWallId!) === lower(wall.id))
        .map((w) => {
          const { width, height, sillHeight } = w.data.attributes;
          const mid = w.data.geometry.offset!;
          return {
            start: mid - width / 2,
            end: mid + width / 2,
            bottom: sillHeight,
            top: sillHeight + height,
          };
        });
      let areaSqIn = 0;
      const memberIds: string[] = [];
      let first: { at: number; depth: number } | null = null;
      for (const { cabinet, offset, group } of onFace) {
        if (group === 'wall' || !counted(cabinet) || !cabinetHasCounter(cabinet, 'base')) continue;
        const box = hostedCabinetHeights(cabinet, 'base', objects);
        if (box === null) continue;
        const { width, depth } = cabinet.data.attributes;
        const start = offset;
        const end = offset + width;
        const counterTop = counterTopHeight(box.top);
        memberIds.push(cabinet.id);
        first ??= { at: start + width / 2, depth };
        // Split the stretch at every wall cabinet and window edge inside it; each piece has one band.
        const cuts = new Set<number>([start, end]);
        for (const s of [...uppers, ...wins])
          for (const x of [s.start, s.end]) if (x > start && x < end) cuts.add(x);
        const xs = [...cuts].sort((a, b) => a - b);
        for (let i = 0; i + 1 < xs.length; i++) {
          const x0 = xs[i]!;
          const x1 = xs[i + 1]!;
          const w = x1 - x0;
          if (w <= 0) continue;
          const mid = (x0 + x1) / 2;
          const above = uppers.filter((u) => u.start < mid && mid < u.end);
          const top =
            above.length > 0 ? Math.min(...above.map((u) => u.bottom)) : counterTop + setHeightIn;
          if (top <= counterTop) continue;
          let h = top - counterTop;
          for (const win of wins) {
            if (!(win.start < mid && mid < win.end)) continue;
            h -= Math.max(0, Math.min(win.top, top) - Math.max(win.bottom, counterTop));
          }
          areaSqIn += w * Math.max(0, h);
        }
      }
      if (first !== null) out.push({ wall, side, areaSqIn, memberIds, ...first });
    }
  }
  return out;
}
