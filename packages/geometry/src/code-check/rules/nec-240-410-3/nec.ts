// EZD-636 (vault/build/assumptions/EZD-630.md Settled rows "Definitions NE2-006, 007, 008, 010", "Outdoor, damp and
// wet locations", "GFCI and AFCI protection", "Distances within 6 ft", "Tub and shower zone"; assumptions/EZD-636.md):
// the reading of the model the NEC Art. 240-410 (3 of 4) rules share: which room a device is in, the NEC room classes,
// a device's location (dry, damp, wet), its circuit and protection, the switch leg's lights and the tub and shower
// zone. No NEC slot before this one is built, so these live beside its rules (EZD-2061: a rule ticket edits only its
// own files). Pure.
import { fixtureOutline } from '../../../fixtures/fixtures';
import { pointInRing } from '../../../rooms/area';
import type { ModelDocument, ModelObject, Point } from '../../../schema';
import { COMPARISON_TOLERANCE_IN } from '../../../tolerance';
import { deviceHasGfci } from '../../../electrical/device-kinds';
import { devicePlanPoint } from '../../../electrical/device-place';

export const tol = COMPARISON_TOLERANCE_IN;

export type Device = Extract<ModelObject, { type: 'device' }>;

/**
 * EZD-3013: a device's place in plan, worked out from its host (electrical/device-place.ts devicePlanPoint). Null
 * when its host wall or run is not in the model and it stores no point; the rules skip such a device.
 */
export const devicePoint = (model: ModelDocument, d: Device): Point | null =>
  devicePlanPoint(d, model.objects);
const inRing = (p: Point | null, ring: readonly Point[]) => p !== null && pointInRing(p, ring);
export type Room = Extract<ModelObject, { type: 'room' }>;
export type Circuit = Extract<ModelObject, { type: 'circuit' }>;
type Fixture = Extract<ModelObject, { type: 'fixture' }>;

// ---------------------------------------------------------------------------------------------------------------
// Object basics.

const lower = (s: string) => s.toLowerCase();
export const sameId = (a: string, b: string) => lower(a) === lower(b);

const statusOf = (o: ModelObject): string | null => {
  const s = (o.data as { status?: unknown }).status;
  return typeof s === 'string' ? s : null;
};
const levelOf = (o: ModelObject): string | null => {
  const l = (o.data as { level?: unknown }).level;
  return typeof l === 'string' ? l : null;
};
export const isNew = (o: ModelObject) => statusOf(o) === 'new';
export const live = (o: ModelObject) => statusOf(o) !== 'demo';
export const sameLevel = (a: ModelObject, b: ModelObject) => {
  const la = levelOf(a);
  const lb = levelOf(b);
  return la !== null && lb !== null && sameId(la, lb);
};

/** A per-object value EZD-620 stores in `data.code`. */
export function codeValue(o: ModelObject, key: string): unknown {
  const code = (o.data as { code?: Record<string, unknown> }).code;
  return code === undefined ? undefined : code[key];
}
/** A yes/no code value: true, false, or null when not set. */
export const yesNo = (o: ModelObject, key: string): boolean | null => {
  const v = codeValue(o, key);
  return typeof v === 'boolean' ? v : null;
};
export const textOf = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
export const numberOf = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export const SWITCH_KINDS: ReadonlySet<string> = new Set(['switch_single', 'switch_3way', 'switch_dimmer']);
// EZD-3120 (AC-EZD-3120-3): GFCI is a device type in the 2.5D model (EZD-3009 receptacle_gfci, GFCI at the device by
// deviceHasGfci); before, a duplex with protection 'gfci'. It is a receptacle to every rule, as that duplex was.
// EZD-2243 (AC-EZD-2243-1; vault/build/assumptions/EZD-2243.md): and the dedicated receptacle an appliance creates
// (cabinets/created-items.ts) and the floor receptacle (EZD-3009). A rule whose catalog check text does not apply to
// one of them leaves it out by name with receptacleWithout.
export const DEDICATED_RECEPTACLE = 'receptacle_dedicated';
export const FLOOR_RECEPTACLE = 'receptacle_floor';
export const RECEPTACLE_KINDS: ReadonlySet<string> = new Set([
  'receptacle_duplex',
  'receptacle_240v',
  'receptacle_gfci',
  DEDICATED_RECEPTACLE,
  FLOOR_RECEPTACLE,
]);
const LEG_KINDS: ReadonlySet<string> = new Set(['recessed_light', 'ceiling_fan']);

export const isDeviceOf =
  (kinds: ReadonlySet<string>) =>
  (o: ModelObject): o is Device =>
    o.type === 'device' && kinds.has(o.data.attributes.kind);
export const isSwitch = isDeviceOf(SWITCH_KINDS);
export const isReceptacle = isDeviceOf(RECEPTACLE_KINDS);
/** EZD-2243: every receptacle but the named kinds, for a rule whose check text leaves them out. */
export const receptacleWithout = (...left: readonly (typeof DEDICATED_RECEPTACLE | typeof FLOOR_RECEPTACLE)[]) =>
  isDeviceOf(new Set([...RECEPTACLE_KINDS].filter((k) => !(left as readonly string[]).includes(k))));
export const isFixtureOf =
  (kinds: ReadonlySet<string>) =>
  (o: ModelObject): o is Fixture =>
    o.type === 'fixture' && kinds.has(o.data.attributes.kind);

// ---------------------------------------------------------------------------------------------------------------
// Geometry.

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Distance from a point to an outline's edge. */
export function distanceToEdge(p: Point, outline: readonly Point[]): number {
  let d = Infinity;
  for (let i = 0; i < outline.length; i++) d = Math.min(d, distanceToSegment(p, outline[i]!, outline[(i + 1) % outline.length]!));
  return d;
}

/** Distance from a point to an outline; 0 inside it or on it. */
export function distanceToOutline(p: Point, outline: readonly Point[]): number {
  if (pointInRing(p, outline)) return 0;
  return distanceToEdge(p, outline);
}

/** Strictly inside: inside the outline and more than the tolerance from its edge (NE3-144, NE3-146). */
export const strictlyInside = (p: Point, outline: readonly Point[]) =>
  pointInRing(p, outline) && distanceToEdge(p, outline) > tol;

// ---------------------------------------------------------------------------------------------------------------
// Rooms.

// A wall device is placed on the wall, so its point may lie on the room's outline or inside the wall's thickness
// (outlines are drawn to the inside finished face, Q-0559). It is in the room whose outline holds it or lies within
// this of it; a point farther out, as on the outside face of an exterior wall, is outdoors (assumptions EZD-636).
export const WALL_DEVICE_REACH_IN = 3;

const roomsOfModel = new WeakMap<ModelDocument, Room[]>();
function rooms(model: ModelDocument): Room[] {
  let list = roomsOfModel.get(model);
  if (list === undefined) {
    list = model.objects.filter((o): o is Room => o.type === 'room' && live(o));
    roomsOfModel.set(model, list);
  }
  return list;
}

/** The rooms a point on the object's level is in: those holding it, else the nearest within WALL_DEVICE_REACH_IN. */
export function roomsAt(model: ModelDocument, p: Point, self: ModelObject): Room[] {
  const onLevel = rooms(model).filter((r) => sameLevel(r, self));
  const holding = onLevel.filter((r) => pointInRing(p, r.data.geometry.boundary));
  if (holding.length > 0) return holding;
  let best = Infinity;
  for (const r of onLevel) best = Math.min(best, distanceToEdge(p, r.data.geometry.boundary));
  if (best > WALL_DEVICE_REACH_IN + tol) return [];
  return onLevel.filter((r) => distanceToEdge(p, r.data.geometry.boundary) <= best + tol);
}

export const deviceRooms = (model: ModelDocument, d: Device): Room[] => {
  const p = devicePoint(model, d);
  return p === null ? [] : roomsAt(model, p, d);
};

// EZD-670 (Q-0791; vault/build/assumptions/EZD-670.md Settled "Porch or lanai location"): a Porch or lanai room is
// outdoors (NE2-047, NE2-061) and damp, not wet (NE3-151 names receptacles under roofed porches and lanais).
export const isPorch = (r: Room) => r.data.attributes.roomType === 'porch_lanai';
/** Outdoors: in no room, or in a Porch or lanai room (EZD-670). */
export const outdoorsIn = (rooms: readonly Room[]) => rooms.length === 0 || rooms.some(isPorch);

const fixtureCenter = (o: ModelObject): Point | null => {
  if (o.type === 'fixture') return o.data.geometry.center;
  if (o.type === 'tile_shower') {
    const f = o.data.geometry.footprint;
    return { x: f.reduce((s, p) => s + p.x, 0) / f.length, y: f.reduce((s, p) => s + p.y, 0) / f.length };
  }
  return null;
};

/** The live fixtures and tile showers whose center lies in the room. */
export function roomFixtures(model: ModelDocument, room: Room): ModelObject[] {
  return model.objects.filter((o) => {
    if (!live(o) || !sameLevel(o, room)) return false;
    const c = fixtureCenter(o);
    return c !== null && pointInRing(c, room.data.geometry.boundary);
  });
}

const kindsIn = (model: ModelDocument, room: Room): Set<string> =>
  new Set(roomFixtures(model, room).map((o) => (o.type === 'fixture' ? o.data.attributes.kind : o.type)));

// NE2-006: a sink (lavatory or sink) plus a toilet, tub, prefab shower or tile shower, whatever the room's type.
export function isBathroom(model: ModelDocument, room: Room): boolean {
  const k = kindsIn(model, room);
  return (k.has('lavatory') || k.has('sink')) && ['toilet', 'tub', 'shower_prefab', 'tile_shower'].some((x) => k.has(x));
}
// NE2-007: typed Kitchen, or a sink plus a range or cooktop.
export function isKitchen(model: ModelDocument, room: Room): boolean {
  if (room.data.attributes.roomType === 'kitchen') return true;
  const k = kindsIn(model, room);
  return k.has('sink') && (k.has('range') || k.has('cooktop'));
}
// NE2-010: typed Laundry, or a washer or dryer.
export function isLaundry(model: ModelDocument, room: Room): boolean {
  if (room.data.attributes.roomType === 'laundry') return true;
  const k = kindsIn(model, room);
  return k.has('washer') || k.has('dryer');
}

// ---------------------------------------------------------------------------------------------------------------
// Location.

export type Location = 'dry' | 'damp' | 'wet';
const isLocation = (v: unknown): v is Location => v === 'dry' || v === 'damp' || v === 'wet';

/**
 * A device's location: its own Location value when typed; else outdoors (in no room) is wet; else its room's
 * Location value; else damp in a Porch or lanai room (EZD-670); else dry, or null when `unknownIndoors` is asked and no room says (NE3-118's missing value).
 */
export function deviceLocation(model: ModelDocument, d: Device, unknownIndoors = false): Location | null {
  const own = codeValue(d, 'location_class');
  if (isLocation(own)) return own;
  const rs = deviceRooms(model, d);
  if (rs.length === 0) return 'wet';
  const typed = rs.map((r) => codeValue(r, 'location_class')).filter(isLocation);
  if (typed.includes('wet')) return 'wet';
  if (typed.includes('damp')) return 'damp';
  if (typed.includes('dry')) return 'dry';
  // EZD-670: a Porch or lanai room with no Location value of its own is damp.
  if (rs.some(isPorch)) return 'damp';
  return unknownIndoors ? null : 'dry';
}

// ---------------------------------------------------------------------------------------------------------------
// Circuits and protection.

export function circuitOf(model: ModelDocument, d: Device): Circuit | null {
  const id = d.data.attributes.circuit;
  if (id === undefined || id === null) return null;
  return model.objects.find((o): o is Circuit => o.type === 'circuit' && sameId(o.id, id)) ?? null;
}

/**
 * EZD-2243: a dedicated receptacle is a 240 V receptacle when its circuit is 2-pole (the range, cooktop or dryer circuit
 * placing the appliance made, cabinets/created-items.ts), else a 125 V one; a 240 V receptacle is always 240 V.
 */
export function is240Receptacle(model: ModelDocument, d: Device): boolean {
  const kind = d.data.attributes.kind;
  if (kind === 'receptacle_240v') return true;
  return kind === DEDICATED_RECEPTACLE && circuitOf(model, d)?.data.attributes.poles === 2;
}

/**
 * EZD-2243: a receptacle with no rating typed that reads as 15 or 20 A (NE3-140, 151, 152, 156): the duplex, as
 * before, and the floor receptacle (a 125 V general-use receptacle); a dedicated receptacle when it is 125 V and its
 * circuit is 20 A or less, or it has none. Any other kind names its rating.
 */
export function untypedIs15or20(model: ModelDocument, d: Device): boolean {
  const kind = d.data.attributes.kind;
  if (kind === 'receptacle_duplex' || kind === FLOOR_RECEPTACLE) return true;
  if (kind !== DEDICATED_RECEPTACLE || is240Receptacle(model, d)) return false;
  const c = circuitOf(model, d);
  return c === null || c.data.attributes.breaker <= 20;
}

const hasGfci = (p: string | null | undefined) => p === 'gfci' || p === 'dual';
const hasAfci = (p: string | null | undefined) => p === 'afci' || p === 'dual';

/**
 * GFCI protected: the device's own protection, or its circuit's (a GFCI breaker). EZD-3009: a receptacle_gfci is
 * GFCI protected at the device with no protection field set (deviceHasGfci).
 */
export function gfciProtected(model: ModelDocument, d: Device): boolean {
  if (deviceHasGfci(d.data.attributes)) return true;
  return hasGfci(circuitOf(model, d)?.data.attributes.protection);
}

/** AFCI protected: the device, its circuit, or any device on that circuit (an outlet branch-circuit AFCI). */
export function afciProtected(model: ModelDocument, d: Device): boolean {
  if (hasAfci(d.data.attributes.protection)) return true;
  const c = circuitOf(model, d);
  if (c === null) return false;
  if (hasAfci(c.data.attributes.protection)) return true;
  return model.objects.some(
    (o) =>
      o.type === 'device' &&
      live(o) &&
      o.data.attributes.circuit != null &&
      sameId(o.data.attributes.circuit, c.id) &&
      hasAfci(o.data.attributes.protection),
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Switch legs (EZD-605): a switch's zone, and the lights and fans inside it on its level.

export type Leg = { zone: Extract<ModelObject, { type: 'switch_zone' }>; devices: Device[] };

export function switchLeg(model: ModelDocument, sw: Device): Leg | null {
  const zoneId = sw.data.attributes.zone;
  if (zoneId === undefined || zoneId === null) return null;
  const zone = model.objects.find(
    (o): o is Extract<ModelObject, { type: 'switch_zone' }> => o.type === 'switch_zone' && live(o) && sameId(o.id, zoneId),
  );
  if (zone === undefined) return null;
  const devices = model.objects.filter(
    (o): o is Device =>
      isDeviceOf(LEG_KINDS)(o) && live(o) && sameLevel(o, zone) && inRing(devicePoint(model, o), zone.data.geometry.boundary),
  );
  return { zone, devices };
}

export const roomById = (model: ModelDocument, id: string): Room | null =>
  model.objects.find((o): o is Room => o.type === 'room' && sameId(o.id, id)) ?? null;

// ---------------------------------------------------------------------------------------------------------------
// Tubs and showers.

const TUB_SHOWER: ReadonlySet<string> = new Set(['tub', 'shower_prefab']);

/** The outlines of the live tubs, prefab showers and tile showers on the object's level. */
export function tubShowerOutlines(model: ModelDocument, self: ModelObject): Point[][] {
  const out: Point[][] = [];
  for (const o of model.objects) {
    if (!live(o) || !sameLevel(o, self)) continue;
    if (isFixtureOf(TUB_SHOWER)(o)) out.push(fixtureOutline(o.data));
    else if (o.type === 'tile_shower') out.push([...o.data.geometry.footprint]);
  }
  return out;
}

/** A room holding a tub, prefab shower or tile shower. */
export const holdsTubOrShower = (model: ModelDocument, room: Room) =>
  roomFixtures(model, room).some((o) => o.type === 'tile_shower' || isFixtureOf(TUB_SHOWER)(o));

export const nearest = (p: Point, outlines: readonly (readonly Point[])[]) =>
  outlines.reduce((d, o) => Math.min(d, distanceToOutline(p, o)), Infinity);

/** Points along an outline, about `step` inches apart, corners included. */
export function alongOutline(outline: readonly Point[], step = 1): Point[] {
  const pts: Point[] = [];
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i]!;
    const b = outline[(i + 1) % outline.length]!;
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
    for (let k = 0; k < n; k++) pts.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  return pts;
}
