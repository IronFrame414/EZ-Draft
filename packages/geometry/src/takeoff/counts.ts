// EZD-1611b (09i Takeoff rules: "Countertops | SF per piece and exposed edge LF, as on screen 04b", "Cabinets,
// fixtures, devices | Counts by code or size, by type and by device type", "Wire | Per circuit: the path along walls
// from the panel to the first device and on to each next device, plus the rise from each device height to the ceiling
// and back down, x (1 + slack) | Slack 15%"; vault/build/assumptions/EZD-1611b.md): the takeoff's countertop, cabinet,
// fixture, device and wire lines, by room and trade, from the working model. EZD-3097: in the `all` scope (the
// default) every object that is not Demo is counted; in the `new` scope New objects only, as the room finishes
// (EZD-1611a), and Existing walls and rooms are used to measure. Demo is never counted in either. Count lines carry a key (piece
// label, cabinet code, fixture kind, device kind, circuit id), never display text; the Takeoff screen (EZD-1613)
// names them. Pure: no DOM, no Node API.
import { cabinetHasCounter } from '../cabinets/heights';
import { cabinetGroup, cabinetRunKind, cabinetRunOverhang } from '../cabinets/hosting';
import { cabinetRunRowPlaces, cabinetRunViewsByLevel } from '../cabinets/run-view';
import { countertopScheduleRows } from '../countertops/schedule';
import { deviceMountHeight, devicePlanPoint } from '../electrical/device-place';
import { deviceDiscipline, deviceHostKinds } from '../electrical/device-kinds';
import { pointInRing } from '../rooms/area';
import type { CabinetHost, DeviceKind, ModelObject, Point, UtilityKind } from '../schema';
import type {
  FireplaceConstruction,
  FixtureKind,
  HvacKind,
  PoolKind,
  SkylightKind,
  ValveKind,
} from '../schema';
import { ceilingHeightAt, ceilingSurface } from '../scene3d/ceiling-mesh';
import { COMPARISON_TOLERANCE_IN } from '../tolerance';
import { dist } from '../vec';
import { wallInsideNormal } from '../walls/frame';
import { DEFAULT_WALL_HEIGHT_IN, wallFaceLines } from '../walls/wall';
import { backsplashFaces } from './backsplash';
export { BACKSPLASH_SET_HEIGHT_IN } from './backsplash';
import {
  catalogItemTakeoff,
  type TakeoffCatalogItemLine,
  type TakeoffItemsByItem,
} from './catalog-items';
import { actTakeoff, type TakeoffActLine, type TakeoffActSettings } from './act';
import { demoTakeoff, type TakeoffDemoLine } from './demo';
import { framingTakeoff, type TakeoffFramingLine } from './building-materials';
import { headerTakeoff, type TakeoffHeaderLine } from './headers';
import {
  selectionTakeoff,
  type TakeoffSelectionLine,
  type TakeoffSelections,
} from './selection-lines';
import {
  roomFinishTakeoff,
  takeoffCounted,
  type TakeoffOptions,
  roundTenth,
  roundUpTenth,
  roundUpWhole,
  type TakeoffLine,
  type TakeoffSettings,
} from './takeoff';

export type TakeoffCountSettings = {
  // Defaults "Waste factors > Countertop" (percent), null when the owner has not entered it.
  countertopWaste: number | null;
  // Defaults "Wire slack" (percent; formulas table 15%).
  wireSlack: number | null;
  // EZD-3102: Defaults "Backsplash height", inches above the counter where no wall cabinet is above (18" when absent).
  backsplashHeightIn?: number;
  // EZD-3111: the box type a catalog item names in its takeoff items (EZD-3029), by lower-case item id. A device whose
  // catalog item is here takes that box type instead of the one its host gives.
  boxTypeByItem?: Readonly<Record<string, TakeoffBoxType>>;
  // EZD-2242: each catalog item's takeoff items (EZD-3029), by item id; an item placed in the model adds a line per
  // takeoff item (catalog-items.ts). Absent: no such lines.
  takeoffItemsByItem?: TakeoffItemsByItem;
};

// EZD-3111 (2.5D build spec "Takeoff > Building materials": "Electrical boxes: one per device by box type";
// vault/build/assumptions/EZD-3111.md): the box types, in line order. The spec names none; they are settled from the
// device's host and kind: a wall box for a wall or run-side device, a ceiling box for a ceiling device, a fan-rated box
// for a ceiling fan and a floor box for a floor device.
export const TAKEOFF_BOX_TYPES = ['wall', 'ceiling', 'fan_rated', 'floor'] as const;
export type TakeoffBoxType = (typeof TAKEOFF_BOX_TYPES)[number];

/**
 * The box a device takes: its catalog item's own box type when `boxTypeByItem` names one; none (null) for a plumbing
 * device (the ice maker box); a fan-rated box for a ceiling fan; else by its host (a device stored with no host reads
 * as on the first host its kind may take).
 */
export function deviceBoxType(
  device: Extract<ModelObject, { type: 'device' }>,
  boxTypeByItem: Readonly<Record<string, TakeoffBoxType>> = {},
): TakeoffBoxType | null {
  const a = device.data.attributes;
  if (deviceDiscipline(a.kind) === 'plumbing') return null;
  const own =
    typeof a.catalogItemId === 'string' ? boxTypeByItem[a.catalogItemId.toLowerCase()] : undefined;
  if (own !== undefined) return own;
  if (a.kind === 'ceiling_fan') return 'fan_rated';
  const host = device.data.geometry.host?.kind ?? deviceHostKinds(a.kind)[0];
  return host === 'ceiling' ? 'ceiling' : host === 'floor' ? 'floor' : 'wall';
}

export const TAKEOFF_COUNT_ITEMS = [
  'countertop',
  'countertop_edge',
  // EZD-3101: the length of the counter-bearing cabinets, and the area of the counter over those no drawn piece covers.
  'countertop_length',
  'countertop_area',
  // EZD-3102: the backsplash band on each wall face with a counter.
  'backsplash',
  'cabinet',
  'fixture',
  // EZD-2033: the phase 57 objects (stairs, skylights, garage doors, valves and the rest), one count line per kind.
  'code_object',
  'device',
  // EZD-3104: the supply, drain, gas and electric points (utility points, by kind), hand-drawn or made by an appliance.
  'connection',
  // EZD-3111: the electrical boxes, one per electrical or lighting device, by box type.
  'box',
  'wire',
] as const;
export type TakeoffCountItem = (typeof TAKEOFF_COUNT_ITEMS)[number];
export type TakeoffCountTrade = 'countertops' | 'cabinets' | 'fixtures' | 'electrical';

export const TAKEOFF_COUNT_TRADE: Readonly<Record<TakeoffCountItem, TakeoffCountTrade>> = {
  countertop: 'countertops',
  countertop_edge: 'countertops',
  countertop_length: 'countertops',
  countertop_area: 'countertops',
  backsplash: 'countertops',
  cabinet: 'cabinets',
  fixture: 'fixtures',
  code_object: 'fixtures',
  device: 'electrical',
  connection: 'fixtures',
  box: 'electrical',
  wire: 'electrical',
};

// EZD-3104 (2.5D build spec "Takeoff > Finish and fixture quantities": "Devices and connections: count by type,
// including those created by appliances"; vault/build/assumptions/EZD-3104.md): one connection line per utility point
// kind, in this order; the water, drain and gas points are the plumber's (Fixtures), the electric point the
// electrician's.
export const TAKEOFF_CONNECTION_KINDS = [
  'water',
  'drain',
  'gas',
  'electric',
] as const satisfies readonly UtilityKind[];
export const TAKEOFF_CONNECTION_TRADE: Readonly<Record<UtilityKind, TakeoffCountTrade>> = {
  water: 'fixtures',
  drain: 'fixtures',
  gas: 'fixtures',
  electric: 'electrical',
};

// EZD-3104 (2.5D build spec "Cabinets: count by code, with where each sits"): where a cabinet line's members sit. A wall
// is named by the side of the room it stands on (model +x east, +y north: the compass point opposite its face's inside
// normal); an island or peninsula run by its kind; any other run (a free run with no wall) as a run.
export const TAKEOFF_CABINET_WHERE = [
  'north',
  'south',
  'east',
  'west',
  'island',
  'peninsula',
  'run',
] as const;
export type TakeoffCabinetWhere = (typeof TAKEOFF_CABINET_WHERE)[number];

/**
 * A cabinet line's key: its code, then `|`, then where it sits and the host's id (`B18|north:<wall id>`,
 * `B24|island:<run id>`), so the same code on two hosts gives two lines and a stored line keeps its place. A key with
 * no `|` (a takeoff stored before EZD-3104) is the code alone.
 */
export const takeoffCabinetKey = (
  code: string,
  where: TakeoffCabinetWhere,
  hostId: string,
): string => `${code}|${where}:${hostId.toLowerCase()}`;

export type TakeoffCountLine = {
  roomId: string | null;
  roomName: string | null;
  trade: TakeoffCountTrade;
  item: TakeoffCountItem;
  // What the line counts: the piece label, the cabinet code (as first met in run order) and its host
  // (takeoffCabinetKey), the fixture or device kind, the utility point kind, the box type (EZD-3111), or the circuit id.
  key: string;
  unit: 'SF' | 'LF' | 'EA';
  // The measured quantity before waste or slack: SF and LF up to 0.1, counts whole.
  qty: number;
  // Countertop SF carry the countertop waste and wire its slack; null when the line has none. pct null: not entered.
  waste: { material: 'countertop' | 'wire'; pct: number | null } | null;
  // With waste or slack: SF up to 0.1, wire up to whole feet; null when the percent is not entered.
  total: number | null;
  // No order unit for these lines (no slab size in the spec or Defaults).
  count: null;
  sourceIds: string[];
};

// The fixture and device kinds the takeoff counts, in line order (assumptions EZD-1611a "Object types takeoff does not
// know", EZD-1611b "Cabinets, fixtures, devices"): a kind not listed gives no line; the ticket that adds a kind adds it
// here.
export const TAKEOFF_FIXTURE_KINDS = [
  'toilet',
  'lavatory',
  'tub',
  'shower_prefab',
  'sink',
  'cooktop',
  'range',
  'hood',
  'refrigerator',
  'dishwasher',
  'disposal',
  'washer',
  'dryer',
  'water_heater',
  // EZD-2044 (AC-EZD-2044-4).
  'shower_head',
  'shower_handle',
  // EZD-2033 (AC-EZD-2033-1): the floor drain EZD-644 adds.
  'floor_drain',
  // EZD-673 (Q-0791, Q-0912; AC-EZD-673-4): the microwave and wall oven EZD-666 adds.
  'microwave',
  'wall_oven',
] as const satisfies readonly FixtureKind[];
export const TAKEOFF_DEVICE_KINDS = [
  'smoke_detector',
  'co_detector',
  'smoke_co_detector',
  'recessed_light',
  'ceiling_fan',
  'speaker',
  'camera',
  'wifi_ap',
  'receptacle_duplex',
  'receptacle_240v',
  'switch_single',
  'switch_3way',
  'switch_dimmer',
  'data',
  'tv',
  'doorbell',
  // EZD-673 (Q-0791, Q-0912; AC-EZD-673-4): the EV charger (EZD-671) and the disconnect (EZD-668).
  'ev_charger',
  'disconnect',
  // EZD-3104 (AC-EZD-3104-2, -3): the EZD-3009 types, among them the dedicated receptacle and ice maker box an appliance
  // creates (EZD-3034).
  'receptacle_gfci',
  'receptacle_dedicated',
  'receptacle_floor',
  'wall_sconce',
  'pendant',
  'ice_maker_box',
] as const satisfies readonly DeviceKind[];

// EZD-2033 (Q-0912, Q-0789; AC-EZD-2033-1; vault/build/assumptions/EZD-2033.md): the phase 57 object types and kinds
// (EZD-644), each a count line (EA, no material quantities) under Fixtures, item `code_object`, in this order. The key
// names the type or kind; a type with kinds gives one line per kind. The fuel-burning appliances, heaters and the
// generator are the hvac kinds EZD-644 adds (the registers, air handler, condenser and exhaust fan are not counted).
export const TAKEOFF_SKYLIGHT_KEYS = {
  skylight: 'skylight',
  tubular: 'tubular_skylight',
} as const satisfies Readonly<Record<SkylightKind, string>>;
export const TAKEOFF_FIREPLACE_KEYS = {
  masonry: 'masonry_fireplace',
  factory_built: 'factory_built_fireplace',
  masonry_heater: 'masonry_heater',
} as const satisfies Readonly<Record<FireplaceConstruction, string>>;
export const TAKEOFF_HVAC_KINDS = [
  'gas_furnace',
  'oil_furnace',
  'boiler',
  'gas_wall_furnace',
  'oil_wall_furnace',
  'unvented_gas_heater',
  'gas_unit_heater',
  'infrared_heater',
  'solid_fuel_stove',
  'fireplace_stove',
  'sauna_heater',
  'generator',
] as const satisfies readonly HvacKind[];
export const TAKEOFF_POOL_KINDS = ['pool', 'spa'] as const satisfies readonly PoolKind[];
export const TAKEOFF_VALVE_KINDS = [
  'rpz',
  'double_check',
  'pvb',
  'avb',
  'mixing',
  'gas_regulator',
  'backwater',
  'aav',
] as const satisfies readonly ValveKind[];
export const TAKEOFF_CODE_OBJECT_KEYS = [
  'stair',
  'guard',
  'ramp',
  'loft',
  ...Object.values(TAKEOFF_SKYLIGHT_KEYS),
  'garage_door',
  'glass_block_wall',
  'glass_block_window',
  ...Object.values(TAKEOFF_FIREPLACE_KEYS),
  ...TAKEOFF_HVAC_KINDS,
  ...TAKEOFF_POOL_KINDS,
  ...TAKEOFF_VALVE_KINDS,
] as const;
export type TakeoffCodeObjectKey = (typeof TAKEOFF_CODE_OBJECT_KEYS)[number];

// No height on the panel object: the wire starts 60" above the floor (assumptions EZD-1611b; the settled example).
export const WIRE_PANEL_HEIGHT_IN = 60;
// A device with no height typed: wall devices at their usual height, ceiling devices at the ceiling (no rise).
export const DEVICE_USUAL_HEIGHT_IN: Readonly<Record<DeviceKind, number | 'ceiling'>> = {
  smoke_detector: 'ceiling',
  co_detector: 'ceiling',
  smoke_co_detector: 'ceiling',
  recessed_light: 'ceiling',
  ceiling_fan: 'ceiling',
  speaker: 'ceiling',
  camera: 'ceiling',
  wifi_ap: 'ceiling',
  receptacle_duplex: 16,
  receptacle_240v: 16,
  switch_single: 48,
  switch_3way: 48,
  switch_dimmer: 48,
  data: 16,
  tv: 16,
  doorbell: 48,
  // EZD-665 (assumptions EZD-665): a wall device at switch height until EZD-671's holster height and EZD-668's
  // height field are read.
  ev_charger: 48,
  disconnect: 48,
  // EZD-3009 (assumptions EZD-3009 "Usual heights"): wall receptacles at the receptacle height, the floor receptacle at
  // the floor, a sconce at 66", the pendant at the ceiling, the ice maker box at 42".
  receptacle_gfci: 16,
  receptacle_dedicated: 16,
  receptacle_floor: 0,
  wall_sconce: 66,
  pendant: 'ceiling',
  ice_maker_box: 42,
};

type Wall = Extract<ModelObject, { type: 'wall' }>;
type Room = Extract<ModelObject, { type: 'room' }>;
type Device = Extract<ModelObject, { type: 'device' }>;
type Panel = Extract<ModelObject, { type: 'panel' }>;
type Circuit = Extract<ModelObject, { type: 'circuit' }>;
type Piece = Extract<ModelObject, { type: 'countertop_piece' }>;
type CabinetRun = Extract<ModelObject, { type: 'cabinet_run' }>;

const SQ_IN_PER_SQ_FT = 144;
const IN_PER_FT = 12;
// Two points this close are one node of the wall path.
const JOIN_IN = 0.01;

const key = (id: string) => id.toLowerCase();
const notDemo = (o: { data: { status: string } }) => o.data.status !== 'demo';

// The area centroid of an outline (its vertex average when it has no area).
function centroid(ring: readonly Point[]): Point {
  let a = 0;
  let cx = 0;
  let cy = 0;
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length]!;
    const c = p.x * q.y - q.x * p.y;
    a += c;
    cx += (p.x + q.x) * c;
    cy += (p.y + q.y) * c;
  });
  if (Math.abs(a) < 1e-9) {
    const n = Math.max(1, ring.length);
    return {
      x: ring.reduce((s, p) => s + p.x, 0) / n,
      y: ring.reduce((s, p) => s + p.y, 0) / n,
    };
  }
  return { x: cx / (3 * a), y: cy / (3 * a) };
}

// The point on segment a-b nearest p, and how far along (0..1).
function nearestOn(p: Point, a: Point, b: Point): { at: Point; t: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return { at: { x: a.x + dx * t, y: a.y + dy * t }, t };
}

type Snap = { wall: Wall; at: Point };

// The point taken to its nearest wall line (centre line) among `walls`; null with no walls.
function snapToWall(p: Point, walls: readonly Wall[]): Snap | null {
  let best: Snap | null = null;
  let bestD = Infinity;
  for (const w of walls) {
    const { at } = nearestOn(p, w.data.geometry.start, w.data.geometry.end);
    const d = dist(p, at);
    if (d < bestD - 1e-9) {
      best = { wall: w, at };
      bestD = d;
    }
  }
  return best;
}

// The shortest path along wall lines from one snapped point to another. Walls join where an end of one meets the other
// (a shared end, or an end on the other's line: a T). Null when no joined path reaches.
function wallPathIn(from: Snap, to: Snap, walls: readonly Wall[]): number | null {
  const nodeKey = (p: Point) => `${Math.round(p.x / JOIN_IN)},${Math.round(p.y / JOIN_IN)}`;
  const adj = new Map<string, Map<string, number>>();
  const link = (a: Point, b: Point) => {
    const ka = nodeKey(a);
    const kb = nodeKey(b);
    if (ka === kb) return;
    const d = dist(a, b);
    for (const [x, y] of [
      [ka, kb],
      [kb, ka],
    ] as const) {
      const m = adj.get(x) ?? new Map<string, number>();
      m.set(y, Math.min(m.get(y) ?? Infinity, d));
      adj.set(x, m);
    }
  };
  const ends = walls.flatMap((w) => [w.data.geometry.start, w.data.geometry.end]);
  for (const w of walls) {
    const { start, end } = w.data.geometry;
    const on: { p: Point; t: number }[] = [
      { p: start, t: 0 },
      { p: end, t: 1 },
    ];
    for (const e of ends) {
      const n = nearestOn(e, start, end);
      if (dist(n.at, e) <= JOIN_IN) on.push({ p: e, t: n.t });
    }
    for (const s of [from, to]) {
      if (s.wall === w) on.push({ p: s.at, t: nearestOn(s.at, start, end).t });
    }
    on.sort((x, y) => x.t - y.t);
    for (let i = 1; i < on.length; i++) link(on[i - 1]!.p, on[i]!.p);
  }
  const src = nodeKey(from.at);
  const dst = nodeKey(to.at);
  if (src === dst) return 0;
  // Dijkstra over the few nodes a plan has.
  const best = new Map<string, number>([[src, 0]]);
  const done = new Set<string>();
  for (;;) {
    let cur: string | null = null;
    let curD = Infinity;
    for (const [k, d] of best) {
      if (!done.has(k) && d < curD) {
        cur = k;
        curD = d;
      }
    }
    if (cur === null) return null;
    if (cur === dst) return curD;
    done.add(cur);
    for (const [next, d] of adj.get(cur) ?? []) {
      if (curD + d < (best.get(next) ?? Infinity)) best.set(next, curD + d);
    }
  }
}

// The room a device stop is in, when known (EZD-3014b: a wall-hosted device's room is read off its host face).
type Stop = { point: Point; level: string; height: number | 'ceiling'; room?: Room | null };
// EZD-3014b: how far off its face a wall-hosted device's room is looked for, inches.
const DEVICE_FACE_NUDGE_IN = 0.5;

// EZD-3105: the rooms a count line can go to and how a point or a device finds its room, shared by the count lines and
// the demo lines (demo.ts). Rooms and walls not Demo.
export function takeoffRoomFinder(objects: readonly ModelObject[]) {
  const rooms = objects.filter((o): o is Room => o.type === 'room' && notDemo(o));
  const walls = objects.filter((o): o is Wall => o.type === 'wall' && notDemo(o));
  const byId = new Map(objects.map((o) => [key(o.id), o]));
  // The room on the object's own level that holds the point (rooms on other floors are never matched).
  const roomAt = (p: Point, level: string) =>
    rooms.find(
      (r) => key(r.data.level) === key(level) && pointInRing(p, r.data.geometry.boundary),
    ) ?? null;
  // EZD-3014b: a wall-hosted device stands on its wall's face (devicePlanPoint), which is the edge of the room that
  // face bounds, and a point on a room's edge may test outside it; such a device is in the room a hair off that face
  // on its host side, as a cabinet tries each side of its run.
  const deviceRoom = (d: Device, p: Point): Room | null => {
    const own = roomAt(p, d.data.level);
    const host = d.data.geometry.host;
    if (own !== null || host?.kind !== 'wall') return own;
    const w = byId.get(key(host.wallId));
    if (w?.type !== 'wall') return null;
    const { start, end } = w.data.geometry;
    const len = dist(start, end);
    if (len === 0) return null;
    const by = host.side === 'left' ? DEVICE_FACE_NUDGE_IN : -DEVICE_FACE_NUDGE_IN;
    const n = { x: -(end.y - start.y) / len, y: (end.x - start.x) / len };
    return roomAt({ x: p.x + n.x * by, y: p.y + n.y * by }, d.data.level);
  };
  return { rooms, walls, byId, roomAt, deviceRoom };
}

// EZD-3105: each base- and upper-row member of every cabinet run at its place in the run view (cabinetRunRowPlaces),
// with the two points just off its footprint's middle on each side of the run line (a cabinet is in the room holding
// the first, else the second).
export function cabinetRowPlaces(objects: readonly ModelObject[]): {
  run: CabinetRun;
  member: ModelObject & { type: 'cabinet_box' | 'cabinet_filler' };
  left: Point;
  right: Point;
}[] {
  const out: ReturnType<typeof cabinetRowPlaces> = [];
  const viewsOn = cabinetRunViewsByLevel(objects);
  for (const run of objects) {
    if (run.type !== 'cabinet_run') continue;
    const { start, axis } = run.data.geometry;
    const views = viewsOn(run.data.level);
    for (const row of ['base', 'upper'] as const) {
      for (const { member: m, x } of cabinetRunRowPlaces(run, row, objects, views)) {
        if (m.type !== 'cabinet_box' && m.type !== 'cabinet_filler') continue;
        const { width, depth } = m.data.attributes;
        const s = x + width / 2;
        const mid = { x: start.x + axis.x * s, y: start.y + axis.y * s };
        const left = { x: mid.x - (axis.y * depth) / 2, y: mid.y + (axis.x * depth) / 2 };
        const right = { x: mid.x + (axis.y * depth) / 2, y: mid.y - (axis.x * depth) / 2 };
        out.push({ run, member: m, left, right });
      }
    }
  }
  return out;
}

export function countTakeoff(
  objects: readonly ModelObject[],
  settings: TakeoffCountSettings,
  opts: TakeoffOptions = {},
): TakeoffCountLine[] {
  const counted = takeoffCounted(opts);
  const { rooms, walls, byId, roomAt, deviceRoom } = takeoffRoomFinder(objects);

  type Acc = {
    room: Room | null;
    item: TakeoffCountItem;
    key: string;
    order: number;
    line: TakeoffCountLine;
  };
  const accs = new Map<string, Acc>();
  const lineRoom = (r: Room | null) => ({
    roomId: r?.id ?? null,
    roomName: r?.data.attributes.name ?? null,
  });
  const countOne = (
    room: Room | null,
    item: 'cabinet' | 'fixture' | 'code_object' | 'device' | 'connection' | 'box',
    k: string,
    groupKey: string,
    order: number,
    id: string,
    trade: TakeoffCountTrade = TAKEOFF_COUNT_TRADE[item],
  ) => {
    const ak = `${room?.id ?? ''}|${item}|${groupKey}`;
    let acc = accs.get(ak);
    if (acc === undefined) {
      acc = {
        room,
        item,
        key: k,
        order,
        line: {
          ...lineRoom(room),
          trade,
          item,
          key: k,
          unit: 'EA',
          qty: 0,
          waste: null,
          total: 0,
          count: null,
          sourceIds: [],
        },
      };
      accs.set(ak, acc);
    }
    acc.line.qty += 1;
    acc.line.total = acc.line.qty;
    acc.line.sourceIds.push(id);
  };
  const place = (
    room: Room | null,
    item: TakeoffCountItem,
    k: string,
    order: number,
    line: TakeoffCountLine,
  ) => accs.set(`${room?.id ?? ''}|${item}|${accs.size}`, { room, item, key: k, order, line });

  // Countertops: SF per New piece (x (1 + countertop waste)) and its exposed edge LF, in the room holding its centroid.
  const pieces = objects
    .filter((o): o is Piece => o.type === 'countertop_piece' && counted(o))
    .sort((a, b) => {
      const p = a.data.attributes.label;
      const q = b.data.attributes.label;
      return p.length - q.length || (p < q ? -1 : p > q ? 1 : 0);
    });
  const ctWaste = settings.countertopWaste;
  pieces.forEach((p, i) => {
    const row = countertopScheduleRows([p.data])[0]!;
    const room = roomAt(centroid(p.data.geometry.outline), p.data.level);
    const sf = row.areaSqIn / SQ_IN_PER_SQ_FT;
    place(room, 'countertop', row.label, i, {
      ...lineRoom(room),
      trade: 'countertops',
      item: 'countertop',
      key: row.label,
      unit: 'SF',
      qty: roundUpTenth(sf),
      waste: { material: 'countertop', pct: ctWaste },
      total: ctWaste === null ? null : roundUpTenth((sf * (100 + ctWaste)) / 100),
      count: null,
      sourceIds: [p.id],
    });
    const lf = roundUpTenth(row.edgeIn / IN_PER_FT);
    place(room, 'countertop_edge', row.label, i, {
      ...lineRoom(room),
      trade: 'countertops',
      item: 'countertop_edge',
      key: row.label,
      unit: 'LF',
      qty: lf,
      waste: null,
      total: lf,
      count: null,
      sourceIds: [p.id],
    });
  });

  // Cabinets: New boxes and fillers by code (EZD-409's grouping: trimmed, case ignored), in the room holding the
  // middle of the member's footprint (its depth off the run line, to the side that is inside a room). EZD-3012b: each
  // member stands at its x in the run view (cabinetRunRowPlaces), so a hosted cabinet beside a gap counts in the room
  // it truly stands in. EZD-3104: and by where it sits (takeoffCabinetKey): its own host (EZD-3006), else its run's
  // wall, else its run; a code on two walls, or on a wall and the island, gives a line for each.
  const compass = (n: Point): TakeoffCabinetWhere =>
    Math.abs(n.y) >= Math.abs(n.x) ? (n.y < 0 ? 'north' : 'south') : n.x < 0 ? 'east' : 'west';
  const onWall = (wallId: string, side: 'left' | 'right' | undefined) => {
    const w = byId.get(key(wallId));
    const n = w?.type === 'wall' ? wallInsideNormal(w, side) : null;
    return n === null ? null : { where: compass(n), id: wallId };
  };
  const onRun = (r: ModelObject | undefined) => {
    if (r?.type !== 'cabinet_run') return null;
    const kind = cabinetRunKind(r);
    return { where: kind === 'island' || kind === 'peninsula' ? kind : ('run' as const), id: r.id };
  };
  const cabinetWhere = (
    host: CabinetHost | undefined,
    run: Extract<ModelObject, { type: 'cabinet_run' }>,
  ): { where: TakeoffCabinetWhere; id: string } =>
    (host?.kind === 'wall' ? onWall(host.wallId, host.side) : null) ??
    (host?.kind === 'run' ? onRun(byId.get(key(host.runId))) : null) ??
    (run.data.geometry.hostWallId === null
      ? null
      : onWall(run.data.geometry.hostWallId, undefined)) ??
    onRun(run)!;
  const hostOrder = new Map<string, number>();
  for (const { run, member: m, left, right } of cabinetRowPlaces(objects)) {
    if (!counted(m)) continue;
    const code = m.data.attributes.code.trim();
    const lvl = run.data.level;
    const at = cabinetWhere(m.data.geometry?.host, run);
    if (!hostOrder.has(key(at.id))) hostOrder.set(key(at.id), hostOrder.size);
    countOne(
      roomAt(left, lvl) ?? roomAt(right, lvl),
      'cabinet',
      takeoffCabinetKey(code, at.where, at.id),
      takeoffCabinetKey(code.toUpperCase(), at.where, at.id),
      hostOrder.get(key(at.id))!,
      m.id,
    );
  }
  const viewsOn = cabinetRunViewsByLevel(objects);

  // EZD-3101 (2.5D build spec "Takeoff > Finish and fixture quantities": "Countertop: length of counter-bearing
  // cabinets; area includes the overhang"; "Cabinet heights" rule 6; vault/build/assumptions/EZD-3101.md): per room,
  // one length line, the summed widths of the counted base-row members the counter runs over (cabinetHasCounter, the
  // EZD-3017 reader; a wall-group member never), on walls and in island and peninsula runs; and one area line for those
  // no counted drawn piece covers (a member is covered when the middle of its footprint is inside a piece's outline on
  // its level). Each run of adjoining uncovered counter members is (length + left and right overhang) x (its deepest
  // member + front and back overhang); only island and peninsula runs have an overhang, the left one on the part
  // holding the run's first counter member and the right one on the part holding its last. Lines round to the nearest 0.1; the area carries the countertop
  // waste. A member stands in the room holding the middle of its footprint, as the cabinet count reads it.
  type CounterAcc = {
    room: Room | null;
    lengthIn: number;
    areaSqIn: number;
    len: string[];
    area: string[];
  };
  const counter = new Map<string, CounterAcc>();
  const counterOf = (room: Room | null) => {
    const k = room?.id ?? '';
    let a = counter.get(k);
    if (a === undefined) {
      a = { room, lengthIn: 0, areaSqIn: 0, len: [], area: [] };
      counter.set(k, a);
    }
    return a;
  };
  const coveredAt = (p: Point, level: string) =>
    pieces.some((q) => key(q.data.level) === key(level) && pointInRing(p, q.data.geometry.outline));
  for (const run of objects) {
    if (run.type !== 'cabinet_run') continue;
    const { start, axis } = run.data.geometry;
    const lvl = run.data.level;
    const over =
      cabinetRunKind(run) === 'wall'
        ? { front: 0, back: 0, left: 0, right: 0 }
        : cabinetRunOverhang(run);
    type Seg = { x0: number; x1: number; depth: number; room: Room | null; ids: string[] };
    const segs: Seg[] = [];
    let seg: Seg | null = null;
    // The run's first and last counter-bearing members: only the part holding them takes the end overhang, so a
    // covered end leaves its overhang to the piece over it.
    let firstId: string | null = null;
    let lastId: string | null = null;
    for (const { member: m, x } of cabinetRunRowPlaces(run, 'base', objects, viewsOn(lvl))) {
      if (!counted(m) || !cabinetHasCounter(m, 'base') || cabinetGroup(m, 'base') === 'wall')
        continue;
      const { width, depth } = m.data.attributes;
      const s = x + width / 2;
      const mid = { x: start.x + axis.x * s, y: start.y + axis.y * s };
      const left = { x: mid.x - (axis.y * depth) / 2, y: mid.y + (axis.x * depth) / 2 };
      const right = { x: mid.x + (axis.y * depth) / 2, y: mid.y - (axis.x * depth) / 2 };
      const room = roomAt(left, lvl) ?? roomAt(right, lvl);
      const at = roomAt(left, lvl) !== null || roomAt(right, lvl) === null ? left : right;
      const acc = counterOf(room);
      acc.lengthIn += width;
      acc.len.push(m.id);
      firstId ??= m.id;
      lastId = m.id;
      if (coveredAt(at, lvl)) {
        seg = null;
        continue;
      }
      if (seg !== null && Math.abs(x - seg.x1) <= COMPARISON_TOLERANCE_IN) {
        seg.x1 = x + width;
        seg.depth = Math.max(seg.depth, depth);
        seg.ids.push(m.id);
      } else {
        seg = { x0: x, x1: x + width, depth, room, ids: [m.id] };
        segs.push(seg);
      }
    }
    segs.forEach((g) => {
      const len =
        g.x1 -
        g.x0 +
        (g.ids[0] === firstId ? over.left : 0) +
        (g.ids[g.ids.length - 1] === lastId ? over.right : 0);
      const acc = counterOf(g.room);
      acc.areaSqIn += len * (g.depth + over.front + over.back);
      acc.area.push(...g.ids);
    });
  }
  for (const a of counter.values()) {
    if (a.len.length > 0) {
      const lf = roundTenth(a.lengthIn / IN_PER_FT);
      place(a.room, 'countertop_length', '', 0, {
        ...lineRoom(a.room),
        trade: 'countertops',
        item: 'countertop_length',
        key: '',
        unit: 'LF',
        qty: lf,
        waste: null,
        total: lf,
        count: null,
        sourceIds: a.len,
      });
    }
    if (a.area.length > 0) {
      const sf = a.areaSqIn / SQ_IN_PER_SQ_FT;
      place(a.room, 'countertop_area', '', 0, {
        ...lineRoom(a.room),
        trade: 'countertops',
        item: 'countertop_area',
        key: '',
        unit: 'SF',
        qty: roundTenth(sf),
        waste: { material: 'countertop', pct: ctWaste },
        total: ctWaste === null ? null : roundTenth((sf * (100 + ctWaste)) / 100),
        count: null,
        sourceIds: a.area,
      });
    }
  }

  // EZD-3102 (2.5D build spec "Finish and fixture quantities" Backsplash row; vault/build/assumptions/EZD-3102.md): one
  // line per wall face with a counter (key: the wall's id and face), in the room a counter member's depth off that face
  // at the middle of its first counter stretch. SF to the nearest 0.1; no waste, so the total is the quantity.
  backsplashFaces(objects, counted, settings.backsplashHeightIn).forEach((f, i) => {
    const face = wallFaceLines(f.wall.data)[f.side];
    const len = dist(face.start, face.end);
    const t =
      len === 0
        ? { x: 0, y: 0 }
        : {
            x: (face.end.x - face.start.x) / len,
            y: (face.end.y - face.start.y) / len,
          };
    // The face's left normal is (-t.y, t.x); the right face looks the other way.
    const by = (f.side === 'left' ? 1 : -1) * (f.depth / 2);
    const p = {
      x: face.start.x + t.x * f.at - t.y * by,
      y: face.start.y + t.y * f.at + t.x * by,
    };
    const room = roomAt(p, f.wall.data.level);
    const sf = roundTenth(f.areaSqIn / SQ_IN_PER_SQ_FT);
    place(room, 'backsplash', `${key(f.wall.id)}:${f.side}`, i, {
      ...lineRoom(room),
      trade: 'countertops',
      item: 'backsplash',
      key: `${key(f.wall.id)}:${f.side}`,
      unit: 'SF',
      qty: sf,
      waste: null,
      total: sf,
      count: null,
      sourceIds: f.memberIds,
    });
  });

  // Fixtures by kind and devices by device type (EZD-3097: every one not Demo, or New only in the `new` scope), in the room holding the fixture's centre or the device.
  for (const o of objects) {
    if (o.type === 'fixture' && counted(o)) {
      const kind = o.data.attributes.kind;
      const at = (TAKEOFF_FIXTURE_KINDS as readonly string[]).indexOf(kind);
      if (at < 0) continue;
      countOne(roomAt(o.data.geometry.center, o.data.level), 'fixture', kind, kind, at, o.id);
    } else if (o.type === 'device' && counted(o)) {
      const kind = o.data.attributes.kind;
      const at = (TAKEOFF_DEVICE_KINDS as readonly string[]).indexOf(kind);
      if (at < 0) continue;
      // EZD-3013: in the room holding its plan place (devicePlanPoint); a device with none is in no room.
      const p = devicePlanPoint(o, objects);
      const room = p === null ? null : deviceRoom(o, p);
      countOne(room, 'device', kind, kind, at, o.id);
      // EZD-3111: and its box, in the same room: one for every electrical or lighting device (every stored kind is in
      // TAKEOFF_DEVICE_KINDS), none for a plumbing one.
      const box = deviceBoxType(o, settings.boxTypeByItem);
      if (box !== null) countOne(room, 'box', box, box, TAKEOFF_BOX_TYPES.indexOf(box), o.id);
    } else if (o.type === 'utility_point' && counted(o)) {
      // EZD-3104: by kind, made by hand or by an appliance (sourceCabinetId) alike, in the room holding its point.
      const kind = o.data.attributes.kind;
      countOne(
        roomAt(o.data.geometry.point, o.data.level),
        'connection',
        kind,
        kind,
        TAKEOFF_CONNECTION_KINDS.indexOf(kind),
        o.id,
        TAKEOFF_CONNECTION_TRADE[kind],
      );
    }
  }

  // EZD-2033: the phase 57 objects, New only (as fixtures), by type and kind, in the room on their own level holding
  // their point: a point or centre as placed; a ramp's, loft's or pool's outline centroid; a guard's point halfway
  // along it. A garage door, a glass block window and a glass block wall sit on a wall line, so each tries its point,
  // then a point just off each face of the wall (left first), as a cabinet tries each side of its run.
  const codeObject = (room: Room | null, k: TakeoffCodeObjectKey, id: string) =>
    countOne(room, 'code_object', k, k, TAKEOFF_CODE_OBJECT_KEYS.indexOf(k), id);
  const halfwayAlong = (pts: readonly Point[]): Point => {
    let total = 0;
    for (let i = 1; i < pts.length; i++) total += dist(pts[i - 1]!, pts[i]!);
    let left = total / 2;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      const d = dist(a, b);
      if (left <= d && d > 0)
        return { x: a.x + ((b.x - a.x) * left) / d, y: a.y + ((b.y - a.y) * left) / d };
      left -= d;
    }
    return pts[0]!;
  };
  const roomBeside = (p: Point, level: string, w: Wall | null): Room | null => {
    const own = roomAt(p, level);
    if (own !== null || w === null) return own;
    const { start, end } = w.data.geometry;
    const len = dist(start, end);
    if (len === 0) return null;
    const off = w.data.attributes.thickness / 2 + 1;
    const nx = -(end.y - start.y) / len;
    const ny = (end.x - start.x) / len;
    return (
      roomAt({ x: p.x + nx * off, y: p.y + ny * off }, level) ??
      roomAt({ x: p.x - nx * off, y: p.y - ny * off }, level)
    );
  };
  const isKey = <K extends string>(list: readonly K[], v: string): v is K =>
    (list as readonly string[]).includes(v);
  for (const o of objects) {
    if (!('status' in o.data) || !counted(o as { data: { status: string } })) continue;
    switch (o.type) {
      case 'stair':
        codeObject(roomAt(o.data.geometry.point, o.data.level), 'stair', o.id);
        break;
      case 'guard':
        codeObject(roomAt(halfwayAlong(o.data.geometry.points), o.data.level), 'guard', o.id);
        break;
      case 'ramp':
        codeObject(roomAt(centroid(o.data.geometry.boundary), o.data.level), 'ramp', o.id);
        break;
      case 'loft':
        codeObject(roomAt(centroid(o.data.geometry.boundary), o.data.level), 'loft', o.id);
        break;
      case 'skylight':
        codeObject(
          roomAt(o.data.geometry.center, o.data.level),
          TAKEOFF_SKYLIGHT_KEYS[o.data.attributes.kind],
          o.id,
        );
        break;
      case 'fireplace':
        codeObject(
          roomAt(o.data.geometry.center, o.data.level),
          TAKEOFF_FIREPLACE_KEYS[o.data.attributes.construction],
          o.id,
        );
        break;
      case 'hvac':
        if (isKey(TAKEOFF_HVAC_KINDS, o.data.attributes.kind))
          codeObject(roomAt(o.data.geometry.center, o.data.level), o.data.attributes.kind, o.id);
        break;
      case 'pool':
        codeObject(
          roomAt(centroid(o.data.geometry.boundary), o.data.level),
          o.data.attributes.kind,
          o.id,
        );
        break;
      case 'valve':
        codeObject(roomAt(o.data.geometry.point, o.data.level), o.data.attributes.kind, o.id);
        break;
      case 'opening': {
        const a = o.data.attributes;
        const k: TakeoffCodeObjectKey | null =
          a.kind === 'garage_door'
            ? 'garage_door'
            : a.kind === 'window' && a.infill === 'glass_block'
              ? 'glass_block_window'
              : null;
        if (k === null) break;
        const hostId = o.data.geometry.hostWallId;
        const host = hostId === null ? undefined : byId.get(key(hostId));
        codeObject(
          roomBeside(o.data.geometry.center, o.data.level, host?.type === 'wall' ? host : null),
          k,
          o.id,
        );
        break;
      }
      case 'wall': {
        if (!o.data.attributes.layers.some((l) => l.material === 'glass_block')) break;
        const { start, end } = o.data.geometry;
        const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
        codeObject(roomBeside(mid, o.data.level, o), 'glass_block_wall', o.id);
        break;
      }
      default:
        break;
    }
  }

  // Wire (EZD-3112, audit decision on spec Q2: one homerun per circuit to the panel, never a run per device): per
  // counted circuit (every non-demo circuit in the `all` scope, an appliance's created circuit among them), from its
  // panel through its devices in the circuit's stored order (devices on it with no place in the order follow in model
  // order), along the walls, plus the rises, x (1 + slack); in the room of its first device.
  const panels = objects.filter((o): o is Panel => o.type === 'panel' && notDemo(o));
  const devices = objects.filter((o): o is Device => o.type === 'device' && notDemo(o));
  const circuits = objects
    .filter((o): o is Circuit => o.type === 'circuit' && counted(o))
    .map((c, i) => {
      const panel = panels.find((p) => key(p.id) === key(c.data.attributes.panel)) ?? null;
      return { c, i, panel, p: panel === null ? Infinity : panels.indexOf(panel) };
    })
    .sort(
      (x, y) => x.p - y.p || x.c.data.attributes.space - y.c.data.attributes.space || x.i - y.i,
    );
  const ceilingAt = (s: Stop, snap: Snap | null) => {
    const room = s.room !== undefined ? s.room : roomAt(s.point, s.level);
    if (room !== null)
      return ceilingHeightAt(
        ceilingSurface(
          room,
          walls.filter((w) => key(w.data.level) === key(s.level)),
        ),
        s.point,
      );
    return snap?.wall.data.attributes.height ?? DEFAULT_WALL_HEIGHT_IN;
  };
  const slack = settings.wireSlack;
  circuits.forEach(({ c, panel }, i) => {
    // EZD-3013: a device's stop is its plan place (devicePlanPoint) at its mount height (deviceMountHeight: a wall or
    // run-side host's height); a device with no plan place is left off the run.
    const placeOf = new Map<Device, Point>();
    const on = devices.filter((d) => {
      const ck = d.data.attributes.circuit;
      if (ck === undefined || ck === null || key(ck) !== key(c.id)) return false;
      const p = devicePlanPoint(d, objects);
      if (p !== null) placeOf.set(d, p);
      return p !== null;
    });
    const ordered: Device[] = [];
    for (const id of c.data.attributes.order ?? []) {
      const d = on.find((x) => key(x.id) === key(id));
      if (d !== undefined && !ordered.includes(d)) ordered.push(d);
    }
    for (const d of on) if (!ordered.includes(d)) ordered.push(d);
    if (ordered.length === 0) return;
    const stops: Stop[] = [
      ...(panel === null
        ? []
        : [
            {
              point: panel.data.geometry.point,
              level: panel.data.level,
              height: WIRE_PANEL_HEIGHT_IN,
            },
          ]),
      ...ordered.map((d) => ({
        point: placeOf.get(d)!,
        level: d.data.level,
        // EZD-3112: a ceiling-hosted device is at the ceiling (no rise), whatever its kind's usual height.
        height:
          d.data.geometry.host?.kind === 'ceiling'
            ? ('ceiling' as const)
            : (deviceMountHeight(d) ?? DEVICE_USUAL_HEIGHT_IN[d.data.attributes.kind]),
        room: deviceRoom(d, placeOf.get(d)!),
      })),
    ];
    const snaps = stops.map((s) =>
      snapToWall(
        s.point,
        walls.filter((w) => key(w.data.level) === key(s.level)),
      ),
    );
    let inches = 0;
    for (let k = 1; k < stops.length; k++) {
      const a = stops[k - 1]!;
      const b = stops[k]!;
      const sa = snaps[k - 1]!;
      const sb = snaps[k]!;
      const along =
        sa !== null && sb !== null && key(a.level) === key(b.level)
          ? wallPathIn(
              sa,
              sb,
              walls.filter((w) => key(w.data.level) === key(a.level)),
            )
          : null;
      inches += along ?? dist(a.point, b.point);
    }
    stops.forEach((s, k) => {
      if (s.height === 'ceiling') return;
      const rise = Math.max(0, ceilingAt(s, snaps[k]!) - s.height);
      // The panel's wire goes up once; each device's comes down to it and goes back up.
      inches += panel !== null && k === 0 ? rise : 2 * rise;
    });
    const lf = inches / IN_PER_FT;
    const room = deviceRoom(ordered[0]!, placeOf.get(ordered[0]!)!);
    place(room, 'wire', c.id, i, {
      ...lineRoom(room),
      trade: 'electrical',
      item: 'wire',
      key: c.id,
      unit: 'LF',
      qty: roundUpTenth(lf),
      waste: { material: 'wire', pct: slack },
      total: slack === null ? null : roundUpWhole((lf * (100 + slack)) / 100),
      count: null,
      sourceIds: [c.id, ...(panel === null ? [] : [panel.id]), ...ordered.map((d) => d.id)],
    });
  });

  // Rooms in model order, then "Not in a room"; in each, the formulas table's order; in each item, label order
  // (countertops), EZD-409's code order (cabinets; EZD-3104: by host as first met in run order, then code), the kind
  // lists' order, or panel then space (wire).
  const codeOf = (k: string) => k.slice(0, k.lastIndexOf('|'));
  const codeOrder = (p: string, q: string) =>
    codeOf(p).toUpperCase().localeCompare(codeOf(q).toUpperCase(), 'en', { numeric: true }) ||
    p.localeCompare(q);
  const all = [...accs.values()];
  const out: TakeoffCountLine[] = [];
  for (const r of [...rooms, null]) {
    out.push(
      ...all
        .filter((a) => a.room === r)
        .sort(
          (x, y) =>
            TAKEOFF_COUNT_ITEMS.indexOf(x.item) - TAKEOFF_COUNT_ITEMS.indexOf(y.item) ||
            x.order - y.order ||
            (x.item === 'cabinet' ? codeOrder(x.key, y.key) : 0),
        )
        .map((a) => a.line),
    );
  }
  return out;
}

// EZD-1611c: the ACT settings are optional; a missing one reads the formulas table's number.
export type TakeoffAllSettings = TakeoffSettings & TakeoffCountSettings & TakeoffActSettings;
// EZD-3105: and the Demo group (demo.ts).
// EZD-3108: and the stud and plate lines (building-materials.ts).
// EZD-3109: and the header lines (headers.ts).
export type TakeoffAnyLine =
  | TakeoffLine
  | TakeoffCountLine
  | TakeoffActLine
  | TakeoffFramingLine
  | TakeoffHeaderLine
  | TakeoffDemoLine
  // EZD-3134: and the Selections group (selection-lines.ts).
  | TakeoffSelectionLine
  // EZD-2242: and the lines a placed catalog item's takeoff items add (catalog-items.ts).
  | TakeoffCatalogItemLine;

// The whole takeoff: per room (model order, then "Not in a room"), the room-finish lines (EZD-1611a) and then these,
// so every room keeps the formulas table's order. EZD-1611c: the ACT lines (09i's last rows) come last.
// EZD-3097: `opts.scope` reaches every part (all by default; new: New objects only).
// EZD-3134: `opts.selections`, the project's selection names and kinds by id, gives the Selections lines (none without).
export function takeoff(
  objects: readonly ModelObject[],
  settings: TakeoffAllSettings,
  opts: TakeoffOptions & { readonly selections?: TakeoffSelections } = {},
): TakeoffAnyLine[] {
  const finishes = roomFinishTakeoff(objects, settings, opts);
  const counts = countTakeoff(objects, settings, opts);
  const act = actTakeoff(objects, settings, opts);
  // EZD-3108: the stud and plate lines, from New walls in both scopes, after the ACT lines.
  const framing = framingTakeoff(objects, settings);
  // EZD-3109: the header lines, from New walls in both scopes, after the studs and plates.
  const headers = headerTakeoff(objects, settings);
  // EZD-3105: the Demo group, last in each room, the same in both scopes.
  const demo = demoTakeoff(objects);
  // EZD-3134: the Selections lines, before the Demo group; the material lines (no room) read the floor, ceiling and
  // counter areas of the lines above.
  const scope = opts.scope === undefined ? {} : { scope: opts.scope };
  const selections = selectionTakeoff(objects, opts.selections ?? {}, settings, scope, [
    ...finishes,
    ...counts,
  ]);
  // EZD-2242: the catalog takeoff item lines, in no room, right after the count lines.
  const items = catalogItemTakeoff(objects, settings.takeoffItemsByItem, opts);
  const roomIds: (string | null)[] = [];
  for (const l of [
    ...finishes,
    ...counts,
    ...items,
    ...act,
    ...framing,
    ...headers,
    ...selections,
    ...demo,
  ])
    if (!roomIds.includes(l.roomId)) roomIds.push(l.roomId);
  const order = (id: string | null) =>
    id === null ? Infinity : objects.findIndex((o) => o.id === id);
  roomIds.sort((a, b) => order(a) - order(b));
  return roomIds.flatMap((id) => [
    ...finishes.filter((l) => l.roomId === id),
    ...counts.filter((l) => l.roomId === id),
    ...items.filter((l) => l.roomId === id),
    ...act.filter((l) => l.roomId === id),
    ...framing.filter((l) => l.roomId === id),
    ...headers.filter((l) => l.roomId === id),
    ...selections.filter((l) => l.roomId === id),
    ...demo.filter((l) => l.roomId === id),
  ]);
}
