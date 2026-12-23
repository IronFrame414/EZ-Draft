// EZD-3017 (2.5D build spec "Geometry and height rules > Cabinet heights", rules 1 to 4, 6 and 7; AC-EZD-3017-1 to -4;
// vault/build/assumptions/EZD-3017.md): where a cabinet stands up the wall, one function per rule. Heights are inches
// from the floor. The wall's cabinetHeights (EZD-3004, walls/wall.ts wallCabinetHeights), the run's baseHeight
// (EZD-3007, hosting.ts cabinetRunBaseHeight) and the cabinet's group and heightOverride (EZD-3006) are the inputs.
// A heightOverride is a base box's own height and a wall box's own top (schema/cabinet.ts). Kept small: the editor's
// first load carries hostedCabinetHeights through cabinetRunLayout (EZD-2080 R1).
import type {
  CabinetHostSide,
  CabinetRow,
  CabinetRunOverhang,
  ModelObject,
  WallData,
} from '../schema';
import { DEFAULT_WALL_CABINET_TOP_IN, wallCabinetHeights } from '../walls/wall';
import { cabinetGroup, cabinetRunBaseHeight, cabinetRunOverhang, cabinetsOnWall } from './hosting';
import type { CabinetRun, CabinetRunMember } from './run';

// Rule 6: the counter is 1 1/2" thick. Rule 7: the toe kick is 4" high and 3" deep unless a toe kick trim is set.
export const CABINET_COUNTERTOP_THICKNESS = 1.5;
export const CABINET_DEFAULT_TOE_KICK = 4;
export const CABINET_DEFAULT_TOE_KICK_DEPTH = 3;

// A cabinet box from `bottom` to `top`.
export type CabinetHeightSpan = { bottom: number; top: number };

type Wall = { data: WallData } | WallData;

const override = (c: CabinetRunMember): number | null | undefined =>
  c.type === 'cabinet_box' ? c.data.attributes.heightOverride : undefined;

const fromFloor = (top: number): CabinetHeightSpan => ({ bottom: 0, top });

// Rule 3's hang: the top is the override, else `wallTop`; the bottom is the top minus the box height.
function hangFrom(c: CabinetRunMember, wallTop: number): CabinetHeightSpan {
  const top = override(c) ?? wallTop;
  return { bottom: top - c.data.attributes.height, top };
}

// Rule 1: a base cabinet on a wall is the wall's base height unless it has an override; its bottom is at 0.
export const baseCabinetOnWallHeights = (c: CabinetRunMember, wall: Wall): CabinetHeightSpan =>
  fromFloor(override(c) ?? wallCabinetHeights(wall).base);

// Rule 2: an island or peninsula base cabinet is the run's base height unless it has an override; bottom at 0.
// `islandBaseHeight` is the project's island_base_height, read when the run has none of its own.
export const islandBaseCabinetHeights = (
  c: CabinetRunMember,
  run: CabinetRun,
  islandBaseHeight?: number,
): CabinetHeightSpan => fromFloor(override(c) ?? cabinetRunBaseHeight(run, islandBaseHeight));

// Rule 3: a wall cabinet's top is the wall's wall-cabinet top unless it has an override; its bottom is the top minus
// its box height.
export const wallCabinetSpan = (c: CabinetRunMember, wall: Wall): CabinetHeightSpan =>
  hangFrom(c, wallCabinetHeights(wall).wallTop);

// Rule 4: a tall cabinet stands on the floor at its own height.
export const tallCabinetHeights = (c: CabinetRunMember): CabinetHeightSpan =>
  fromFloor(c.data.attributes.height);

// Rule 6: the counter top is the base box height plus the counter's thickness.
export const counterTopHeight = (baseBoxHeight: number): number =>
  baseBoxHeight + CABINET_COUNTERTOP_THICKNESS;

// Rule 6: whether the counter runs over the cabinet: its counter flag. A box with no flag, and a filler, panel, corner
// or shelf (which carry none), read as before: every base-row member but a tall box (assumptions/EZD-3017.md).
export const cabinetHasCounter = (c: CabinetRunMember, row: CabinetRow): boolean =>
  row === 'base' &&
  (c.type !== 'cabinet_box' ||
    (c.data.attributes.counter ??
      (c.data.attributes.boxType !== 'tall' && cabinetGroup(c, row) !== 'tall')));

// Rule 6: the counter's overhang past the boxes, from the run (0 on every side when it has none).
export const counterOverhang: (run: CabinetRun) => CabinetRunOverhang = cabinetRunOverhang;

// Rule 7: the toe kick's height and depth; a toe kick trim's own height when one is set.
export const toeKickSize = (trimHeight?: number | null): { height: number; depth: number } => ({
  height: trimHeight ?? CABINET_DEFAULT_TOE_KICK,
  depth: CABINET_DEFAULT_TOE_KICK_DEPTH,
});

// A hosted member's box by the rules: by its group (cabinetGroup) and its host. A tall member takes rule 4, as does an
// appliance without the counter flag (one with it stands as a base cabinet, so the counter over it meets its
// neighbours'; assumptions/EZD-3017.md). On a wall host a wall-group member takes rule 3 and the rest rule 1; on a run
// host (island or peninsula) the base members take rule 2 and a wall-group member hangs from the run's attached wall,
// else the default wall top. Null when the member has no host, or its host is not in the model as that kind: the
// caller keeps the member's own stored height.
export function hostedCabinetHeights(
  c: CabinetRunMember,
  row: CabinetRow,
  objects: readonly ModelObject[],
  islandBaseHeight?: number,
): CabinetHeightSpan | null {
  const host = c.data.geometry?.host;
  if (host === undefined) return null;
  const find = (id = '') => objects.find((o) => o.id.toLowerCase() === id.toLowerCase());
  const h = find(host.kind === 'wall' ? host.wallId : host.runId);
  if (h?.type !== (host.kind === 'wall' ? 'wall' : 'cabinet_run')) return null;
  const group = cabinetGroup(c, row);
  if (group === 'tall' || (group === 'appliance' && !cabinetHasCounter(c, 'base')))
    return tallCabinetHeights(c);
  if (h.type === 'wall')
    return group === 'wall' ? wallCabinetSpan(c, h) : baseCabinetOnWallHeights(c, h);
  if (h.type !== 'cabinet_run') return null;
  if (group !== 'wall') return islandBaseCabinetHeights(c, h, islandBaseHeight);
  const w = find(h.data.attributes.attachedWallId);
  return w?.type === 'wall' ? wallCabinetSpan(c, w) : hangFrom(c, DEFAULT_WALL_CABINET_TOP_IN);
}

// EZD-3023 (2.5D build spec "Device mounting defaults (editable)": the over-counter rule "applies when a receptacle's
// offset falls within a counter run on the same wall"): the counter's spans on one face of a wall. Each is a member
// hosted on that face with the counter over it (rule 6, cabinetHasCounter; a wall-group member is never under the
// counter), from its offset to its offset plus its width (inches from the wall's start), and its counter top (rule 6,
// over the box height of rule 1, so a cabinet's own override and the wall's base height both count). Box spans only,
// the run's overhang left out (assumptions/EZD-3023.md). Nearest the wall's start first.
export type CounterSpan = { start: number; end: number; top: number };

export function counterSpansOnWall(
  objects: readonly ModelObject[],
  wallId: string,
  side: CabinetHostSide,
): CounterSpan[] {
  const spans: CounterSpan[] = [];
  for (const { cabinet, offset, group } of cabinetsOnWall(objects, wallId, side)) {
    if (group === 'wall' || !cabinetHasCounter(cabinet, 'base')) continue;
    const box = hostedCabinetHeights(cabinet, 'base', objects);
    if (box === null) continue;
    spans.push({
      start: offset,
      end: offset + cabinet.data.attributes.width,
      top: counterTopHeight(box.top),
    });
  }
  return spans;
}
