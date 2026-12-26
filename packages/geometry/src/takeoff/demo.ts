// EZD-3105 (2.5D build spec "Takeoff": "Demo walls are excluded from new-work quantities and counted separately for
// demo"; "Finish and fixture quantities": "Demo: demo wall length and area, demo openings and items"; AC-EZD-3105-1 to
// -3; vault/build/assumptions/EZD-3105.md): the Demo group of lines, per room, from the working model's Demo objects,
// in both scopes (EZD-3097). A demo wall goes to the first room (model order) whose outline runs along one of its
// faces, else "Not in a room":
// - demo wall length: the inside-face length (the face the room runs along; with no room, the wall's stored line,
//   which is its inside face), LF to the nearest 0.1;
// - demo wall area: that length x the wall's height, one face, SF to the nearest 0.1;
// - demo openings: a count by opening kind, in the room whose outline runs along the opening, else the room holding
//   its centre;
// - demo items: a count of Demo cabinets by code, fixtures by kind and devices by device type, in the room the count
//   lines (counts.ts) would put them in.
// A Demo quantity is never added into any other line: every other line reads only objects that are not Demo. Pure: no
// DOM, no Node API.
import { devicePlanPoint } from '../electrical/device-place';
import { OPENING_KINDS, type ModelObject, type Point } from '../schema';
import { wallFaceLines, wallLength } from '../walls/wall';
import {
  TAKEOFF_DEVICE_KINDS,
  TAKEOFF_FIXTURE_KINDS,
  cabinetRowPlaces,
  takeoffRoomFinder,
} from './counts';
import { roomFacePieces, roundTenth } from './takeoff';

export const TAKEOFF_DEMO_ITEMS = [
  'demo_wall_length',
  'demo_wall_area',
  'demo_opening',
  'demo_item',
] as const;
export type TakeoffDemoItem = (typeof TAKEOFF_DEMO_ITEMS)[number];

// A demo item line's key names what it counts and its kind of object, so a cabinet code never meets a kind name.
export const DEMO_ITEM_TYPES = ['cabinet', 'fixture', 'device'] as const;
export type TakeoffDemoItemType = (typeof DEMO_ITEM_TYPES)[number];
export const takeoffDemoItemKey = (type: TakeoffDemoItemType, what: string): string =>
  `${type}:${what}`;

export type TakeoffDemoLine = {
  roomId: string | null;
  roomName: string | null;
  trade: 'demo';
  item: TakeoffDemoItem;
  // Empty for the wall lines; the opening kind; or takeoffDemoItemKey (`cabinet:B24`, `fixture:sink`).
  key: string;
  unit: 'LF' | 'SF' | 'EA';
  qty: number;
  waste: null;
  total: number;
  count: null;
  sourceIds: string[];
};

type Wall = Extract<ModelObject, { type: 'wall' }>;
type Opening = Extract<ModelObject, { type: 'opening' }>;
type Room = Extract<ModelObject, { type: 'room' }>;

const SQ_IN_PER_SQ_FT = 144;
const IN_PER_FT = 12;
const isDemo = (o: ModelObject): boolean =>
  'status' in o.data && (o.data as { status?: unknown }).status === 'demo';

export function demoTakeoff(objects: readonly ModelObject[]): TakeoffDemoLine[] {
  const { rooms, roomAt, deviceRoom } = takeoffRoomFinder(objects);
  const allWalls = objects.filter((o): o is Wall => o.type === 'wall');
  const demoWalls = allWalls.filter(isDemo);
  const demoOpenings = objects.filter((o): o is Opening => o.type === 'opening' && isDemo(o));

  type Acc = {
    room: Room | null;
    item: TakeoffDemoItem;
    key: string;
    order: number;
    line: TakeoffDemoLine;
  };
  const accs = new Map<string, Acc>();
  const acc = (
    room: Room | null,
    item: TakeoffDemoItem,
    k: string,
    group: string,
    order: number,
    unit: TakeoffDemoLine['unit'],
  ): Acc => {
    const ak = `${room?.id ?? ''}|${item}|${group}`;
    let a = accs.get(ak);
    if (a === undefined) {
      a = {
        room,
        item,
        key: k,
        order,
        line: {
          roomId: room?.id ?? null,
          roomName: room?.data.attributes.name ?? null,
          trade: 'demo',
          item,
          key: k,
          unit,
          qty: 0,
          waste: null,
          total: 0,
          count: null,
          sourceIds: [],
        },
      };
      accs.set(ak, a);
    }
    return a;
  };
  const addId = (a: Acc, id: string) => {
    if (!a.line.sourceIds.includes(id)) a.line.sourceIds.push(id);
  };

  // Demo walls: inches and square inches summed per room, turned into LF and SF once.
  const wallSums = new Map<Room | null, { inches: number; sqIn: number }>();
  for (const w of demoWalls) {
    let room: Room | null = null;
    let inches = wallLength(w.data.geometry);
    for (const r of rooms) {
      const piece = roomFacePieces(r, [w], [])[0];
      if (piece === undefined) continue;
      const face = wallFaceLines(w.data)[piece.side];
      room = r;
      inches = Math.hypot(face.end.x - face.start.x, face.end.y - face.start.y);
      break;
    }
    const sum = wallSums.get(room) ?? { inches: 0, sqIn: 0 };
    sum.inches += inches;
    sum.sqIn += inches * w.data.attributes.height;
    wallSums.set(room, sum);
    addId(acc(room, 'demo_wall_length', '', '', 0, 'LF'), w.id);
    addId(acc(room, 'demo_wall_area', '', '', 0, 'SF'), w.id);
  }
  for (const [room, sum] of wallSums) {
    const len = acc(room, 'demo_wall_length', '', '', 0, 'LF').line;
    len.qty = roundTenth(sum.inches / IN_PER_FT);
    len.total = len.qty;
    const area = acc(room, 'demo_wall_area', '', '', 0, 'SF').line;
    area.qty = roundTenth(sum.sqIn / SQ_IN_PER_SQ_FT);
    area.total = area.qty;
  }

  const countOne = (
    room: Room | null,
    item: TakeoffDemoItem,
    k: string,
    group: string,
    order: number,
    id: string,
  ) => {
    const a = acc(room, item, k, group, order, 'EA');
    a.line.qty += 1;
    a.line.total = a.line.qty;
    a.line.sourceIds.push(id);
  };

  // Demo openings by kind: the room whose outline runs along the opening (on any wall, Demo or not), else the room
  // holding its centre.
  for (const o of demoOpenings) {
    const along = rooms.find((r) =>
      roomFacePieces(r, allWalls, [o]).some((p) => p.openings.includes(o)),
    );
    const room = along ?? roomAt(o.data.geometry.center, o.data.level);
    const kind = o.data.attributes.kind;
    countOne(room, 'demo_opening', kind, kind, OPENING_KINDS.indexOf(kind), o.id);
  }

  // Demo items: cabinets by code (as first met, grouped without case), then fixtures and devices by kind in the count
  // lines' kind order. A kind the count lines do not list gives no line.
  for (const { run, member: m, left, right } of cabinetRowPlaces(objects)) {
    if (!isDemo(m)) continue;
    const code = m.data.attributes.code.trim();
    const lvl = run.data.level;
    countOne(
      roomAt(left, lvl) ?? roomAt(right, lvl),
      'demo_item',
      takeoffDemoItemKey('cabinet', code),
      `cabinet:${code.toUpperCase()}`,
      0,
      m.id,
    );
  }
  for (const o of objects) {
    if (!isDemo(o)) continue;
    if (o.type === 'fixture') {
      const kind = o.data.attributes.kind;
      const at = (TAKEOFF_FIXTURE_KINDS as readonly string[]).indexOf(kind);
      if (at < 0) continue;
      const k = takeoffDemoItemKey('fixture', kind);
      countOne(roomAt(o.data.geometry.center, o.data.level), 'demo_item', k, k, 1 + at, o.id);
    } else if (o.type === 'device') {
      const kind = o.data.attributes.kind;
      const at = (TAKEOFF_DEVICE_KINDS as readonly string[]).indexOf(kind);
      if (at < 0) continue;
      const p: Point | null = devicePlanPoint(o, objects);
      const k = takeoffDemoItemKey('device', kind);
      countOne(
        p === null ? null : deviceRoom(o, p),
        'demo_item',
        k,
        k,
        1 + TAKEOFF_FIXTURE_KINDS.length + at,
        o.id,
      );
    }
  }

  // Rooms in model order, then "Not in a room"; in each, wall length, wall area, openings in kind order, items
  // (cabinets in code order, then fixtures, then devices).
  const codeOf = (k: string) => k.slice(k.indexOf(':') + 1).toUpperCase();
  const all = [...accs.values()];
  const out: TakeoffDemoLine[] = [];
  for (const r of [...rooms, null]) {
    out.push(
      ...all
        .filter((a) => a.room === r)
        .sort(
          (x, y) =>
            TAKEOFF_DEMO_ITEMS.indexOf(x.item) - TAKEOFF_DEMO_ITEMS.indexOf(y.item) ||
            x.order - y.order ||
            (x.item === 'demo_item' && x.order === 0
              ? codeOf(x.key).localeCompare(codeOf(y.key), 'en', { numeric: true })
              : 0),
        )
        .map((a) => a.line),
    );
  }
  return out;
}
