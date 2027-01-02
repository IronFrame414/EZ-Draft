// EZD-660 (Q-0789; phase-57 EZD-660; AC-EZD-660-1 to -3; vault/build/assumptions/EZD-660.md): the checks of NE4-104 to
// NE4-114 on EZD-659's pool and spa (schema/pool.ts: `boundary` is the inside wall; kind pool or spa; indoor;
// self-contained listed unit; Listed integral GFCI; rim height). ./rules.ts registers them in catalog order in place of
// the not-checked entries EZD-639 left.
//
// Distances (Settled "Distance to a spa or pool"): horizontal, from the inside wall to the device's point, and only for
// a device in the spa's own room (a device in another room does not count: the path may not pass a wall or doorway).
// The spa's room is the room holding the middle of its outline, as EZD-659 decides indoor; a spa in no drawn room
// counts devices in no drawn room. Numbers from the catalog check text: NE4-105 6 ft to 10 ft, NE4-106 6 ft and 10 ft,
// NE4-107 5 ft, 12 ft and 7.5 ft, NE4-108 5 ft.
// Water level (Settled "NE4-107 water level"): the floor plus the spa's rim height (0 when not given).
import { deviceMountHeight } from '../../../electrical/device-place';
import { ceilingHeightAt } from '../../../scene3d/ceiling-mesh';
import type { ModelDocument, ModelObject, Point } from '../../../schema';
import type { RuleContext, RuleOutcome } from '../../engine';
import { roomCeilingSurface } from '../nec-100-230-1/panel';
import {
  SWITCH_KINDS,
  deviceRooms,
  distanceToOutline,
  gfciProtected,
  isDeviceOf,
  devicePoint,
  isNew,
  live,
  roomsAt,
  sameId,
  sameLevel,
  tol,
  type Device,
  type Room,
  DEDICATED_RECEPTACLE,
  FLOOR_RECEPTACLE,
  is240Receptacle,
} from '../nec-240-410-3/nec';

export const POOL_SPA_NUMBERS = {
  // NE4-105 (680.43(A)): a general-purpose receptacle between 6 ft and 10 ft from the inside wall.
  requiredReceptacleFromIn: 72,
  requiredReceptacleToIn: 120,
  // NE4-106 (680.43(A)(1)-(3)): no receptacle closer than 6 ft; GFCI within 10 ft.
  receptacleMinIn: 72,
  receptacleGfciIn: 120,
  // NE4-107 (680.43(B)): over the spa or within 5 ft; 12 ft above the water without GFCI, 7.5 ft with it.
  luminaireReachIn: 60,
  luminaireNoGfciIn: 144,
  luminaireGfciIn: 90,
  // NE4-108 (680.43(C)): switches at least 5 ft from the inside wall.
  switchMinIn: 60,
} as const;
const N = POOL_SPA_NUMBERS;

// The names a cannot-check result gives: the pool inspector's own label (en.ts, EZD-659 Settled wording "Listed
// integral GFCI"), the electric point and circuit names of ./rules.ts, and the ceiling height of nec-240-410-4.
export const POOL_SPA_NEED = {
  integral_gfci: 'Listed integral GFCI',
  electric_point: 'Electric point',
  circuit: 'Circuit',
  ceiling_height: 'Ceiling height',
} as const;
const missing = (key: keyof typeof POOL_SPA_NEED): RuleOutcome => ({
  status: 'missing',
  need: POOL_SPA_NEED[key],
});
const pass: RuleOutcome = { status: 'pass' };
const fail = (values: Record<string, string | number | boolean>): RuleOutcome => ({
  status: 'fail',
  values,
});
const r2 = (n: number) => Math.round(n * 100) / 100;

export type Pool = Extract<ModelObject, { type: 'pool' }>;
type Circuit = Extract<ModelObject, { type: 'circuit' }>;
type UtilityPoint = Extract<ModelObject, { type: 'utility_point' }>;

// ---------------------------------------------------------------------------------------------------------------
// The pool and spa.

const isPoolObject = (o: ModelObject): o is Pool => o.type === 'pool' && live(o);
/** A live spa or hot tub, indoor or outdoor (NE4-110). */
export const isSpa = (o: ModelObject): o is Pool =>
  isPoolObject(o) && o.data.attributes.kind === 'spa';
/** A live indoor spa or hot tub (NE4-104 to NE4-109). */
export const isIndoorSpa = (o: ModelObject): o is Pool => isSpa(o) && o.data.attributes.indoor;
/** A live pool (NE4-111 to NE4-114). */
export const isPool = (o: ModelObject): o is Pool =>
  isPoolObject(o) && o.data.attributes.kind === 'pool';
export const newIndoorSpa = (o: ModelObject) => isIndoorSpa(o) && isNew(o);
export const newSpa = (o: ModelObject) => isSpa(o) && isNew(o);

const middle = (ring: readonly Point[]): Point => ({
  x: ring.reduce((s, p) => s + p.x, 0) / ring.length,
  y: ring.reduce((s, p) => s + p.y, 0) / ring.length,
});

/** The rooms of a spa: those holding the middle of its outline. */
export const spaRooms = (model: ModelDocument, spa: Pool): Room[] =>
  roomsAt(model, middle(spa.data.geometry.boundary), spa);

/** A device in the spa's own room (both in no drawn room counts as the same place). */
function sameRoom(model: ModelDocument, spa: Pool, d: Device): boolean {
  const a = spaRooms(model, spa);
  const b = deviceRooms(model, d);
  if (a.length === 0 || b.length === 0) return a.length === 0 && b.length === 0;
  return a.some((r) => b.some((x) => sameId(r.id, x.id)));
}

/** Horizontal distance from the spa's inside wall to the device (0 over the spa). */
// EZD-3013: at the device's worked-out place; a device with no place is out of every reach.
export const spaDistance = (model: ModelDocument, spa: Pool, d: Device): number => {
  const p = devicePoint(model, d);
  return p === null ? Infinity : distanceToOutline(p, spa.data.geometry.boundary);
};

/** The live indoor spas in the device's room on its level, within `reach` of it. */
function indoorSpasNear(model: ModelDocument, d: Device, reach: number): Pool[] {
  return model.objects.filter(
    (s): s is Pool =>
      isIndoorSpa(s) &&
      sameLevel(s, d) &&
      sameRoom(model, s, d) &&
      spaDistance(model, s, d) <= reach + tol,
  );
}
const nearest = (model: ModelDocument, spas: readonly Pool[], d: Device) =>
  Math.min(...spas.map((s) => spaDistance(model, s, d)));

/** A live device of `pred` near a live indoor spa, when the device or that spa is New (the NE4-099 pattern). */
const deviceNearSpa =
  (pred: (o: ModelObject) => o is Device, reach: number) =>
  (o: ModelObject, ctx: RuleContext): boolean => {
    if (!pred(o) || !live(o)) return false;
    const spas = indoorSpasNear(ctx.model, o, reach);
    return spas.length > 0 && (isNew(o) || spas.some(isNew));
  };

// Every receptacle (NE4-106's distance).
const isAnyReceptacle = isDeviceOf(new Set(['receptacle_duplex', 'receptacle_240v', DEDICATED_RECEPTACLE, FLOOR_RECEPTACLE]));
// EZD-2243 (vault/build/assumptions/EZD-2243.md): the floor receptacle is a 125 V general-purpose receptacle (NE4-105,
// 106); the dedicated receptacle an appliance creates is 125 V when its circuit is not 2-pole (NE4-106's GFCI) and
// serves its appliance, so it is never the spa's required general-purpose receptacle (NE4-105). NE4-106's distance
// reads every receptacle.
// 125 V, 15 or 20 A general-purpose receptacles: the duplex receptacle (a 240 V receptacle is not one; NE4-099) and
// the floor receptacle.
const isGeneralPurpose = isDeviceOf(new Set(['receptacle_duplex', FLOOR_RECEPTACLE]));
const is125 = (model: ModelDocument, d: Device) =>
  d.data.attributes.kind === DEDICATED_RECEPTACLE ? !is240Receptacle(model, d) : isGeneralPurpose(d);
const isSwitch = isDeviceOf(SWITCH_KINDS);
// Luminaires, lighting outlets and ceiling fans: EZD-602's recessed light and ceiling fan.
const isLightOrFan = isDeviceOf(new Set(['recessed_light', 'ceiling_fan']));

// ---------------------------------------------------------------------------------------------------------------
// NE4-105: at least one general-purpose receptacle 6 ft to 10 ft from the inside wall, in the spa's room. Checked on a
// New indoor spa, or an indoor spa whose room gets a New receptacle.
export function spaReceptacleWhen(o: ModelObject, ctx: RuleContext): boolean {
  if (!isIndoorSpa(o)) return false;
  if (isNew(o)) return true;
  return ctx.model.objects.some(
    (d) => isGeneralPurpose(d) && live(d) && isNew(d) && sameLevel(d, o) && sameRoom(ctx.model, o, d),
  );
}
export function spaReceptacle(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const spa = o as Pool;
  const found = ctx.model.objects.some((d) => {
    if (!isGeneralPurpose(d) || !live(d) || !sameLevel(d, spa) || !sameRoom(ctx.model, spa, d))
      return false;
    const distance = spaDistance(ctx.model, spa, d);
    return (
      distance >= N.requiredReceptacleFromIn - tol && distance <= N.requiredReceptacleToIn + tol
    );
  });
  return found
    ? pass
    : fail({
        measure: 'spa_receptacle',
        from: N.requiredReceptacleFromIn,
        to: N.requiredReceptacleToIn,
      });
}

// NE4-106: a receptacle within 10 ft of the inside wall. Closer than 6 ft fails on distance (tested first); a 125 V
// receptacle not GFCI protected fails with measure gfci. One result per receptacle.
export const spaNearReceptacle = deviceNearSpa(isAnyReceptacle, N.receptacleGfciIn);
export function spaReceptacleDistance(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const d = o as Device;
  const distance = nearest(ctx.model, indoorSpasNear(ctx.model, d, N.receptacleGfciIn), d);
  if (distance < N.receptacleMinIn - tol)
    return fail({ measure: 'spa_distance', measured: r2(distance), required: N.receptacleMinIn });
  if (is125(ctx.model, d) && !gfciProtected(ctx.model, d)) return fail({ measure: 'gfci' });
  return pass;
}

// NE4-107: a light or fan over the spa or within 5 ft of its inside wall. Its height above the water: the device's
// height, or the ceiling over it; less the spa's rim height. 12 ft passes; with GFCI, 7.5 ft passes. Below 7.5 ft only
// a GFCI damp-location luminaire of the permitted types may be used, which the model cannot tell, so it warns.
export const spaNearLight = deviceNearSpa(isLightOrFan, N.luminaireReachIn);

// Settled "NE4-107 water level": the device's mounting height, or the ceiling height for a ceiling light. A recessed
// light is in the ceiling, so it reads the ceiling over its point; a ceiling fan reads its typed height (it may hang on
// a downrod), else the ceiling.
function heightOf(model: ModelDocument, d: Device): number | null {
  const h = deviceMountHeight(d);
  if (d.data.attributes.kind !== 'recessed_light' && typeof h === 'number') return h;
  const p = devicePoint(model, d);
  if (p === null) return null;
  for (const room of deviceRooms(model, d)) {
    const s = roomCeilingSurface(model, room);
    if (s !== null) return ceilingHeightAt(s, p);
  }
  return null;
}
export function spaLightHeight(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const d = o as Device;
  const spas = indoorSpasNear(ctx.model, d, N.luminaireReachIn);
  const height = heightOf(ctx.model, d);
  if (height === null) return missing('ceiling_height');
  const water = Math.max(...spas.map((s) => s.data.attributes.rimHeight ?? 0));
  const above = height - water;
  if (above >= N.luminaireNoGfciIn - tol) return pass;
  const gfci = gfciProtected(ctx.model, d);
  if (gfci && above >= N.luminaireGfciIn - tol) return pass;
  return fail({
    measure: 'spa_light_height',
    measured: r2(Math.max(above, 0)),
    required: gfci ? N.luminaireGfciIn : N.luminaireNoGfciIn,
  });
}

// NE4-108: a switch in the spa's room at least 5 ft from its inside wall. Checked on a New switch, or any switch in the
// room of a New indoor spa (within reach of the room, so every switch there is looked at).
export const spaNearSwitch = deviceNearSpa(isSwitch, Infinity);
export function spaSwitchDistance(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const d = o as Device;
  const distance = nearest(ctx.model, indoorSpasNear(ctx.model, d, Infinity), d);
  return distance < N.switchMinIn - tol
    ? fail({ measure: 'spa_distance', measured: r2(distance), required: N.switchMinIn })
    : pass;
}

// NE4-110 (Needs data): the outlet supplying a New spa needs GFCI unless the listed unit has integral GFCI. Listed
// integral GFCI not set gives cannot-check naming it; Yes passes; No looks at the spa's electric point, then its circuit
// (the NE4-098 reading).
function pointServing(model: ModelDocument, o: ModelObject): UtilityPoint | null {
  return (
    model.objects.find(
      (u): u is UtilityPoint =>
        u.type === 'utility_point' &&
        live(u) &&
        u.data.attributes.kind === 'electric' &&
        u.data.attributes.servesObjectId !== null &&
        sameId(u.data.attributes.servesObjectId, o.id),
    ) ?? null
  );
}
const hasGfci = (p: unknown) => p === 'gfci' || p === 'dual';
export function spaGfci(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const spa = o as Pool;
  const integral = spa.data.attributes.integralGfci;
  if (integral === null) return missing('integral_gfci');
  if (integral) return pass;
  const point = pointServing(ctx.model, spa);
  if (point === null) return missing('electric_point');
  if (hasGfci(point.data.attributes.protection)) return pass;
  const id = point.data.attributes.circuit;
  const c =
    id == null
      ? null
      : (ctx.model.objects.find((x): x is Circuit => x.type === 'circuit' && sameId(x.id, id)) ??
        null);
  if (c === null) return missing('circuit');
  return hasGfci(c.data.attributes.protection) ? pass : fail({ measure: 'gfci' });
}
