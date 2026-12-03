// EZD-611b (09c Code check engine; vault/build/assumptions/EZD-611b.md): what the code rules read off the model, worked
// out once per model and shared by every rule: the rooms an object sits in (the alteration scope's own locator), room
// types and floor areas, which openings face outdoors, the code values entered in the inspector, and the one object a
// project-level rule or a Reminder hangs on. Browser and server. Never changes the model.
import {
  alterationScope,
  outlineAreaSqIn,
  pointInRing,
  roomLocator,
  type AlterationScope,
  type ModelDocument,
  type ModelObject,
  type Point,
  type RoomType,
  type RuleContext,
} from '@ezdraft/geometry';

export type RoomObject = Extract<ModelObject, { type: 'room' }>;
export type WallObject = Extract<ModelObject, { type: 'wall' }>;
export type OpeningObject = Extract<ModelObject, { type: 'opening' }>;

const lower = (id: string) => id.toLowerCase();

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** The object's status (new, existing, demo), or null for an object with none. */
export function statusOf(object: ModelObject): string | null {
  const data = object.data as unknown;
  return isRecord(data) && typeof data.status === 'string' ? data.status : null;
}

export const isNew = (object: ModelObject) => statusOf(object) === 'new';
export const isDemo = (object: ModelObject) => statusOf(object) === 'demo';

/** The object's kind attribute (a device's, fixture's, hvac's or opening's kind), or null. */
export function kindOf(object: ModelObject): string | null {
  const data = object.data as unknown;
  if (!isRecord(data) || !isRecord(data.attributes)) return null;
  return typeof data.attributes.kind === 'string' ? data.attributes.kind : null;
}

/** A code value entered in the inspector's Code section (schema `data.code`); undefined when not set. */
export function codeValue(object: ModelObject, key: string): string | number | boolean | undefined {
  const code = (object.data as { code?: Record<string, unknown> }).code;
  const v = code?.[key];
  return typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? v : undefined;
}

export const codeNumber = (object: ModelObject, key: string): number | undefined => {
  const v = codeValue(object, key);
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
};

export const codeYesNo = (object: ModelObject, key: string): boolean | undefined => {
  const v = codeValue(object, key);
  return typeof v === 'boolean' ? v : undefined;
};

export const codeText = (object: ModelObject, key: string): string | undefined => {
  const v = codeValue(object, key);
  return typeof v === 'string' && v.trim() !== '' ? v : undefined;
};

/** A project code value (ctx.project: the project fields and the values computed from them). */
export const projectValue = (ctx: RuleContext, key: string): unknown => ctx.project[key];

export const roomTypeOf = (room: RoomObject): RoomType | null => room.data.attributes.roomType;

// Q-0762: Living covers living, family, dining and den; Other means not known.
export const HABITABLE_ROOM_TYPES: readonly RoomType[] = ['bedroom', 'living', 'kitchen'];
export const isRoomTypeKnown = (room: RoomObject) => {
  const t = roomTypeOf(room);
  return t !== null && t !== 'other';
};

/** Stored floor area in square feet, not rounded (assumptions EZD-611a: checks use stored values). */
export const floorAreaSqFt = (room: RoomObject) => outlineAreaSqIn(room.data.geometry.boundary) / 144;

export type ModelIndex = {
  model: ModelDocument;
  scope: AlterationScope;
  rooms: readonly RoomObject[];
  wall: (id: string | null | undefined) => WallObject | undefined;
  // The rooms an object sits in (the alteration scope's rules: named room, bordering rooms of a wall or host wall, the
  // room holding its point).
  roomsOf: (object: ModelObject) => RoomObject[];
  // The rooms holding any of the given points on the object's floor (a duct run's corners).
  roomsAt: (points: readonly Point[], level: string) => RoomObject[];
  // Openings hosted on a wall.
  openingsOn: (wall: WallObject) => OpeningObject[];
  // An opening on a wall that borders at most one drawn room: it faces outdoors (or space not drawn). EZD-616: a host
  // wall whose Exterior wall value is set decides instead.
  isExteriorOpening: (opening: ModelObject) => boolean;
  // The openings of a room that face outdoors.
  exteriorOpeningsOf: (room: RoomObject) => OpeningObject[];
  // The rooms along a wall: each room whose outline edge runs along it, the side it lies on and the stretch it covers.
  bordersOf: (wall: WallObject) => WallBorder[];
  // A wall with drawn rooms on one side only (or none): an outer wall, or one whose other side is not drawn.
  isOuterWall: (wall: WallObject) => boolean;
  // The rooms an opening opens into: the rooms along its host wall at its position (else the rooms holding its point).
  roomsOfOpening: (opening: OpeningObject) => RoomObject[];
  // Where two rooms lie on opposite sides of a wall: the wall and the shared stretch along it (inches from its start).
  commonStretches: (a: RoomObject, b: RoomObject) => { wall: WallObject; from: number; to: number }[];
  // An opening's position along its host wall (inches from the wall's start), or null.
  alongWall: (opening: OpeningObject) => number | null;
  // The room a project-level rule reports on: the first altered room, else the first room (never a demolished one: the
  // engine gives a demolished object no result).
  anchorRoom: RoomObject | undefined;
  // First-match memo for rules that report once (Reminders): rule id → the object.
  firsts: Map<string, ModelObject | null>;
};

export type WallBorder = { room: RoomObject; side: 'left' | 'right'; from: number; to: number };

// Like the alteration scope's border test (code-check/scope.ts): an outline edge parallel to the wall, within the wall's
// thickness of the wall's line and overlapping the wall along its length, on the same floor (outlines are on the inside faces, Q-0559).
// Walls are not split where a partition tees in (09k), so one wall may run along several rooms: each border keeps the
// stretch of the wall its edge covers and the side its room lies on.
const BORDER_TOLERANCE_IN = 0.01;
const PARALLEL_SIN_TOLERANCE = 0.02;
const SIDE_PROBE_IN = 1;
// An opening is at a room's stretch when its center lies within this of it.
const STRETCH_TOLERANCE_IN = 0.5;

function wallBorders(wall: WallObject, rooms: readonly RoomObject[]): WallBorder[] {
  const { start, end } = wall.data.geometry;
  const wx = end.x - start.x;
  const wy = end.y - start.y;
  const len = Math.hypot(wx, wy);
  if (len === 0) return [];
  const u = { x: wx / len, y: wy / len };
  const n = { x: -u.y, y: u.x };
  const reach = wall.data.attributes.thickness + BORDER_TOLERANCE_IN;
  const level = lower(wall.data.level);
  const out: WallBorder[] = [];
  for (const r of rooms) {
    if (lower(r.data.level) !== level || isDemo(r)) continue;
    const ring = r.data.geometry.boundary;
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length] as Point;
      const ex = b.x - a.x;
      const ey = b.y - a.y;
      const eLen = Math.hypot(ex, ey);
      if (eLen === 0 || Math.abs(ex * wy - ey * wx) / (eLen * len) > PARALLEL_SIN_TOLERANCE) return;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (Math.abs((mid.x - start.x) * n.x + (mid.y - start.y) * n.y) > reach) return;
      const ta = (a.x - start.x) * u.x + (a.y - start.y) * u.y;
      const tb = (b.x - start.x) * u.x + (b.y - start.y) * u.y;
      const from = Math.max(0, Math.min(ta, tb));
      const to = Math.min(len, Math.max(ta, tb));
      if (to <= from) return;
      const left = pointInRing({ x: mid.x + n.x * SIDE_PROBE_IN, y: mid.y + n.y * SIDE_PROBE_IN }, ring);
      const right = pointInRing({ x: mid.x - n.x * SIDE_PROBE_IN, y: mid.y - n.y * SIDE_PROBE_IN }, ring);
      if (left === right) return;
      out.push({ room: r, side: left ? 'left' : 'right', from, to });
    });
  }
  return out;
}

const INDEX = new WeakMap<ModelDocument, ModelIndex>();

export function modelIndex(model: ModelDocument): ModelIndex {
  const cached = INDEX.get(model);
  if (cached) return cached;
  const scope = alterationScope(model);
  const locate = roomLocator(model);
  const rooms = model.objects.filter((o): o is RoomObject => o.type === 'room');
  const walls = new Map(
    model.objects.filter((o): o is WallObject => o.type === 'wall').map((w) => [lower(w.id), w]),
  );
  const openingsByWall = new Map<string, OpeningObject[]>();
  for (const o of model.objects) {
    if (o.type !== 'opening' || o.data.geometry.hostWallId === null) continue;
    const k = lower(o.data.geometry.hostWallId);
    openingsByWall.set(k, [...(openingsByWall.get(k) ?? []), o]);
  }
  const located = new Map<string, RoomObject[]>();
  const roomsOf = (object: ModelObject): RoomObject[] => {
    const k = lower(object.id);
    let r = located.get(k);
    if (r === undefined) {
      r = locate(object);
      located.set(k, r);
    }
    return r;
  };
  const wall = (id: string | null | undefined) => (id ? walls.get(lower(id)) : undefined);
  const borders = new Map<string, WallBorder[]>();
  const bordersOf = (w: WallObject): WallBorder[] => {
    const k = lower(w.id);
    let b = borders.get(k);
    if (b === undefined) {
      b = wallBorders(w, rooms);
      borders.set(k, b);
    }
    return b;
  };
  // EZD-616 (assumptions EZD-616 Settled "Exterior wall"): the wall's own Exterior wall value, when set, decides;
  // not set, the plan does (drawn rooms on one side only).
  const exteriorFlag = (w: WallObject): boolean | undefined => {
    const v = (w.data as { code?: Record<string, unknown> }).code?.exterior_wall;
    return typeof v === 'boolean' ? v : undefined;
  };
  const isOuterWall = (w: WallObject) => exteriorFlag(w) ?? new Set(bordersOf(w).map((b) => b.side)).size <= 1;
  const alongWall = (o: OpeningObject): number | null => {
    const host = wall(o.data.geometry.hostWallId);
    if (host === undefined) return null;
    const { start, end } = host.data.geometry;
    const len = Math.hypot(end.x - start.x, end.y - start.y);
    if (len === 0) return null;
    const c = o.data.geometry.center;
    return ((c.x - start.x) * (end.x - start.x) + (c.y - start.y) * (end.y - start.y)) / len;
  };
  // The borders of an opening's host wall at its position.
  const bordersAt = (o: OpeningObject): WallBorder[] | null => {
    const host = wall(o.data.geometry.hostWallId);
    const t = alongWall(o);
    if (host === undefined || t === null) return null;
    return bordersOf(host).filter((b) => t >= b.from - STRETCH_TOLERANCE_IN && t <= b.to + STRETCH_TOLERANCE_IN);
  };
  const roomsOfOpening = (o: OpeningObject): RoomObject[] => {
    const at = bordersAt(o);
    if (at === null) return roomsOf(o);
    const out: RoomObject[] = [];
    for (const b of at) if (!out.some((r) => lower(r.id) === lower(b.room.id))) out.push(b.room);
    return out;
  };
  // Exterior: hosted on a wall with drawn rooms on one side only at the opening's position.
  // EZD-616: the host wall's Exterior wall value, when set, decides.
  const isExteriorOpening = (o: ModelObject): boolean => {
    if (o.type !== 'opening') return false;
    const host = wall(o.data.geometry.hostWallId);
    const flag = host === undefined ? undefined : exteriorFlag(host);
    if (flag !== undefined) return flag;
    const at = bordersAt(o);
    return at !== null && new Set(at.map((b) => b.side)).size <= 1;
  };
  const sameRoom = (a: RoomObject, b: RoomObject) => lower(a.id) === lower(b.id);
  const index: ModelIndex = {
    model,
    scope,
    rooms,
    wall,
    roomsOf,
    roomsAt: (points, level) =>
      rooms.filter(
        (r) =>
          lower(r.data.level) === lower(level) &&
          points.some((p) => pointInRing(p, r.data.geometry.boundary)),
      ),
    openingsOn: (w) => (openingsByWall.get(lower(w.id)) ?? []).filter((o) => !isDemo(o)),
    isExteriorOpening,
    exteriorOpeningsOf: (room) =>
      model.objects.filter(
        (o): o is OpeningObject =>
          o.type === 'opening' &&
          !isDemo(o) &&
          isExteriorOpening(o) &&
          roomsOfOpening(o).some((r) => sameRoom(r, room)),
      ),
    bordersOf,
    isOuterWall,
    roomsOfOpening,
    alongWall,
    commonStretches: (a, b) => {
      const out: { wall: WallObject; from: number; to: number }[] = [];
      for (const w of walls.values()) {
        if (isDemo(w)) continue;
        const bs = bordersOf(w);
        for (const x of bs.filter((y) => sameRoom(y.room, a)))
          for (const y of bs.filter((z) => sameRoom(z.room, b) && z.side !== x.side)) {
            const from = Math.max(x.from, y.from);
            const to = Math.min(x.to, y.to);
            if (to > from) out.push({ wall: w, from, to });
          }
      }
      return out;
    },
    anchorRoom: rooms.find((r) => !isDemo(r) && scope.isAltered(r)) ?? rooms.find((r) => !isDemo(r)),
    firsts: new Map(),
  };
  INDEX.set(model, index);
  return index;
}

/** A `when` that holds only for the project's anchor room: a project-level rule reports once. */
export const isAnchorRoom = (object: ModelObject, ctx: RuleContext): boolean => {
  const anchor = modelIndex(ctx.model).anchorRoom;
  return anchor !== undefined && lower(anchor.id) === lower(object.id);
};

/**
 * A `when` for a rule that reports once: it holds only for the first object in model order that is not demolished and
 * meets the trigger (assumptions EZD-611b: one checklist item per Reminder). The trigger reads only the model, so the
 * memo per model holds whatever the project values.
 */
export function firstMatch(
  ruleId: string,
  trigger: (object: ModelObject, index: ModelIndex) => boolean,
): (object: ModelObject, ctx: RuleContext) => boolean {
  return (object, ctx) => {
    const index = modelIndex(ctx.model);
    let first = index.firsts.get(ruleId);
    if (first === undefined) {
      first = ctx.model.objects.find((o) => !isDemo(o) && trigger(o, index)) ?? null;
      index.firsts.set(ruleId, first);
    }
    return first !== null && lower(first.id) === lower(object.id);
  };
}

/** The wall's left normal (unit), walking start to end; the layers are listed left face first. */
export function leftNormal(wall: WallObject): Point | null {
  const { start, end } = wall.data.geometry;
  const len = Math.hypot(end.x - start.x, end.y - start.y);
  if (len === 0) return null;
  return { x: -(end.y - start.y) / len, y: (end.x - start.x) / len };
}
