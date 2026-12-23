// EZD-1611c (09i Takeoff rules: "ACT tile | Count of grid cells in the laid-out grid, full and cut, x (1 + waste) |
// Waste 5%", "ACT mains | Room dimension across the mains / main spacing, rounded up, x run length / 12 ft pieces |
// Mains at 4 ft", "ACT cross tees | 4 ft tees at 2 ft on center between mains; for a 2 x 2 grid, one 2 ft tee per 4 ft
// tee", "ACT wall angle | Room perimeter / 12 ft pieces", "Hanger wire | One per 4 ft along each main | 4 ft spacing";
// vault/build/assumptions/EZD-1611c.md Settled "ACT lines"): the takeoff's ACT ceiling lines, from EZD-511's laid-out
// grid. Grids not Demo (EZD-3097 `all` scope, the default) or New grids only (`new` scope), in the grid's room, under
// the Ceiling trade.
// - Tile: the grid's cells, full and cut, that lie in the room; total = cells x (1 + ACT waste), rounded up.
// - Mains: ceil(across-dimension / main spacing) mains, each the room's run along the mains; pieces = ceil(LF / 12).
// - Cross tees: the grid's tee segments between mains (cut ones too). On a 2 x 2 grid every other grid line across
//   is a main, starting at the first, and one 2 ft tee is added per 4 ft tee.
// - Wall angle: the room perimeter; pieces = ceil(LF / 12).
// - Hanger wire: ceil(run along the mains / hanger spacing) per main.
// Pure: no DOM, no Node API.
import { actGridLayout, actMinBorderShare, type ActGridLayout } from '../ceiling/act-grid';
import { pointInRing } from '../rooms/area';
import type { ModelObject, Point } from '../schema';
import { roundUpTenth, roundUpWhole, takeoffCounted, type TakeoffOptions } from './takeoff';

export type TakeoffActSettings = {
  // Defaults "ACT waste" (percent; formulas table 5%). Null when not entered: the tile line keeps its count only.
  actWaste?: number | null;
  // Defaults "ACT main spacing" and "Hanger wire spacing" (inches; formulas table 4 ft each).
  actMainSpacingIn?: number;
  hangerSpacingIn?: number;
  // Defaults "ACT minimum border" ('1/4', '1/3', '1/2'), which lays the grid out (EZD-511).
  actMinBorder?: string;
};

export const ACT_DEFAULTS = { actWaste: 5, actMainSpacingIn: 48, hangerSpacingIn: 48 } as const;

export const TAKEOFF_ACT_ITEMS = [
  'act_tile',
  'act_main',
  'act_cross_tee_4',
  'act_cross_tee_2',
  'act_wall_angle',
  'act_hanger_wire',
] as const;
export type TakeoffActItem = (typeof TAKEOFF_ACT_ITEMS)[number];

export type TakeoffActLine = {
  roomId: string | null;
  roomName: string | null;
  trade: 'ceiling';
  item: TakeoffActItem;
  // The grid's module ('2x2' or '2x4'); the Takeoff screen (EZD-1613) names the line from it.
  key: string;
  unit: 'EA' | 'LF';
  // Counts whole; LF up to 0.1.
  qty: number;
  // Only the tile line carries the ACT waste; pct null: not entered.
  waste: { material: 'act'; pct: number | null } | null;
  // Tile: with waste, whole (null when the waste is not entered). Other lines: their count, or null for LF lines.
  total: number | null;
  // Mains and wall angle are ordered in 12 ft pieces.
  count: { unit: 'pieces'; value: number } | null;
  sourceIds: string[];
};

type Grid = Extract<ModelObject, { type: 'act_grid' }>;
type Room = Extract<ModelObject, { type: 'room' }>;

const IN_PER_FT = 12;
const PIECE_IN = 12 * IN_PER_FT;
// Float noise below this does not push a count up to the next whole one.
const EPS = 1e-9;
const ceilCount = (x: number) => Math.ceil(x - EPS);

function at(layout: ActGridLayout, a: number, b: number): Point {
  const m = layout.alongMain.dir;
  const c = layout.acrossMains.dir;
  return { x: m.x * a + c.x * b, y: m.y * a + c.y * b };
}

// A piece of the grid lies in the room when its middle or one of its ends or corners does.
const inRoom = (ring: readonly Point[], pts: readonly Point[]) =>
  pts.some((p) => pointInRing(p, ring));

function perimeterIn(ring: readonly Point[]): number {
  let s = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    s += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return s;
}

export function actTakeoff(
  objects: readonly ModelObject[],
  settings: TakeoffActSettings,
  opts: TakeoffOptions = {},
): TakeoffActLine[] {
  const counted = takeoffCounted(opts);
  const waste = settings.actWaste === undefined ? ACT_DEFAULTS.actWaste : settings.actWaste;
  const spacing =
    settings.actMainSpacingIn !== undefined && settings.actMainSpacingIn > 0
      ? settings.actMainSpacingIn
      : ACT_DEFAULTS.actMainSpacingIn;
  const hanger =
    settings.hangerSpacingIn !== undefined && settings.hangerSpacingIn > 0
      ? settings.hangerSpacingIn
      : ACT_DEFAULTS.hangerSpacingIn;
  const share = actMinBorderShare(settings.actMinBorder);

  const rooms = new Map<string, Room>();
  for (const o of objects) if (o.type === 'room') rooms.set(o.id, o);

  const out: TakeoffActLine[] = [];
  for (const o of objects) {
    if (o.type !== 'act_grid' || !counted(o)) continue;
    const grid: Grid = o;
    const room = rooms.get(grid.data.geometry.roomId);
    if (room === undefined || room.data.status === 'demo') continue;
    const ring = room.data.geometry.boundary;
    const layout = actGridLayout(grid.data, room.data, share);
    const A = layout.alongMain;
    const B = layout.acrossMains;
    const module = grid.data.attributes.module;

    // Tiles: every cell between the walls and the grid lines, full and cut, that lies in the room.
    const aEdges = [A.from, ...A.lines, A.to];
    const bEdges = [B.from, ...B.lines, B.to];
    let tiles = 0;
    for (let i = 0; i + 1 < aEdges.length; i++)
      for (let j = 0; j + 1 < bEdges.length; j++) {
        const [a0, a1, b0, b1] = [aEdges[i]!, aEdges[i + 1]!, bEdges[j]!, bEdges[j + 1]!];
        const pts = [
          at(layout, (a0 + a1) / 2, (b0 + b1) / 2),
          at(layout, a0, b0),
          at(layout, a1, b0),
          at(layout, a1, b1),
          at(layout, a0, b1),
        ];
        if (inRoom(ring, pts)) tiles++;
      }

    // The grid's mains: every line across on a 2 x 4 grid; every other one, from the first, on a 2 x 2 grid.
    const mainLines = module === '2x4' ? B.lines : B.lines.filter((_, k) => k % 2 === 0);
    const spans = [B.from, ...mainLines, B.to];
    let tees = 0;
    for (const a of A.lines)
      for (let j = 0; j + 1 < spans.length; j++) {
        const [b0, b1] = [spans[j]!, spans[j + 1]!];
        const pts = [at(layout, a, (b0 + b1) / 2), at(layout, a, b0), at(layout, a, b1)];
        if (inRoom(ring, pts)) tees++;
      }

    const runIn = A.to - A.from;
    const mains = ceilCount((B.to - B.from) / spacing);
    const mainIn = mains * runIn;
    const perimIn = perimeterIn(ring);
    const hangers = mains * ceilCount(runIn / hanger);

    const base = {
      roomId: room.id,
      roomName: room.data.attributes.name,
      trade: 'ceiling' as const,
      key: module,
      sourceIds: [grid.id],
    };
    const each = (item: TakeoffActItem, n: number): TakeoffActLine => ({
      ...base,
      item,
      unit: 'EA',
      qty: n,
      waste: null,
      total: n,
      count: null,
    });
    const pieces = (item: TakeoffActItem, inches: number): TakeoffActLine => ({
      ...base,
      item,
      unit: 'LF',
      qty: roundUpTenth(inches / IN_PER_FT),
      waste: null,
      total: null,
      count: { unit: 'pieces', value: roundUpWhole(inches / PIECE_IN) },
    });
    out.push({
      ...base,
      item: 'act_tile',
      unit: 'EA',
      qty: tiles,
      waste: { material: 'act', pct: waste },
      total: waste === null ? null : roundUpWhole((tiles * (100 + waste)) / 100),
      count: null,
    });
    out.push(pieces('act_main', mainIn));
    out.push(each('act_cross_tee_4', tees));
    if (module === '2x2') out.push(each('act_cross_tee_2', tees));
    out.push(pieces('act_wall_angle', perimIn));
    out.push(each('act_hanger_wire', hangers));
  }
  return out;
}
