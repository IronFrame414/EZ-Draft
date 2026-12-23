// EZD-3034 (2.5D build spec "Model data > Catalog item": "Items it creates on other sheets (a dishwasher adds a dedicated
// circuit and a supply and drain)"; "Model data > Device and fixture" sourceCabinetId "Set when an appliance or cabinet
// creates the item"; audit decision row "Spec Q8"; AC-EZD-3034-1 to -4; vault/build/assumptions/EZD-3034.md): the items
// an appliance creates when it is placed, which of them go when it is deleted, and how they follow when it moves. Pure.
//   - circuit: a dedicated receptacle on the wall behind the appliance, at the appliance's offset along that wall and
//     the project's default height (electrical/mounting.ts), and, when the project has a panel, a circuit on it in its
//     next free space, sized from the item's electrical data. With no panel the receptacle is made with no circuit.
//   - water_supply and drain: a utility point of kind water and one of kind drain, on the wall face behind it.
//   - gas: a utility point of kind gas, the same way.
//   - ice_maker_box: an ice maker box on the wall behind it at its default height.
// Every created item carries sourceCabinetId, the appliance's id. Deleting the appliance deletes every object that names
// it (createdItemIds); moving it moves them by the same amount (createdItemsFollow). Nothing is ever made again, so an
// item the user deletes by hand stays deleted.
import { moveDevicePlace } from '../electrical/device-move';
import { breakerSizes } from '../electrical/load-calc-cases';
import { defaultMountingHeight } from '../electrical/mounting';
import type { DeviceKind, ModelObject, ObjectStatus, Point } from '../schema';
import { add, cross, dot, sub } from '../vec';
import { offsetOfPoint } from '../walls/frame';
import { wallFaceLines, wallLength, type WallObject } from '../walls/wall';

/** The kinds of item a catalog item creates (decision row "Spec Q8"; the catalog_item.creates column, EZD-3029). */
export const CREATED_ITEM_KINDS = [
  'circuit',
  'water_supply',
  'drain',
  'gas',
  'ice_maker_box',
] as const;
export type CreatedItemKind = (typeof CREATED_ITEM_KINDS)[number];

/** The catalog item's electrical data (EZD-3028): VA, volts and whether its circuit is dedicated. */
export type CreatedItemsElectrical = { va: number; volts: 120 | 240; dedicated: boolean };

type Fixture = Extract<ModelObject, { type: 'fixture' }>;
type Device = Extract<ModelObject, { type: 'device' }>;
type UtilityPoint = Extract<ModelObject, { type: 'utility_point' }>;
type Circuit = Extract<ModelObject, { type: 'circuit' }>;
type Panel = Extract<ModelObject, { type: 'panel' }>;

export type CreatedItemsInput = {
  /** The appliance just placed. */
  appliance: Fixture;
  /** The item's creates list. */
  creates: readonly { kind: CreatedItemKind }[];
  /** The item's electrical data; null when it has none. */
  electrical: CreatedItemsElectrical | null;
  /** The model the appliance is placed into (without it). */
  objects: readonly ModelObject[];
  /** The created circuit's name. */
  circuitName: string;
  /** The project's Defaults (mounting heights); null or absent reads as the spec's numbers. */
  defaults?: Readonly<Record<string, unknown>> | null;
  newId: () => string;
  status: ObjectStatus;
};

// How far behind the appliance's back edge a wall may be and still be the wall behind it (inches).
export const CREATED_WALL_REACH_IN = 12;

const lower = (s: string) => s.toLowerCase();

function closestOnSegment(p: Point, a: Point, b: Point): Point {
  const d = sub(b, a);
  const l2 = dot(d, d);
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), d) / l2));
  return add(a, d, t);
}

export type WallBehind = { wall: WallObject; side: 'left' | 'right'; offset: number; point: Point };

/**
 * The wall behind a fixture: of the walls on its floor whose line is within half its depth, the wall's thickness and
 * CREATED_WALL_REACH_IN of its centre, the nearest that lies behind it (the back is the axis's left), else the nearest.
 * Its side is the face the fixture's centre is on, its offset the centre's foot along the wall (held to the wall) and
 * its point the face point at that offset. Null with no wall that near.
 */
export function wallBehind(fixture: Fixture, objects: readonly ModelObject[]): WallBehind | null {
  const { center, axis } = fixture.data.geometry;
  const back: Point = { x: -axis.y, y: axis.x };
  let best: { wall: WallObject; d: number; behind: boolean } | null = null;
  for (const o of objects) {
    if (o.type !== 'wall' || lower(o.data.level) !== lower(fixture.data.level)) continue;
    const w = o as WallObject;
    const { start, end } = w.data.geometry;
    if (wallLength(w.data.geometry) <= 0) continue;
    const foot = closestOnSegment(center, start, end);
    const d = Math.hypot(foot.x - center.x, foot.y - center.y);
    if (d > fixture.data.attributes.depth / 2 + w.data.attributes.thickness + CREATED_WALL_REACH_IN)
      continue;
    const behind = dot(sub(foot, center), back) >= 0;
    if (best === null || (behind && !best.behind) || (behind === best.behind && d < best.d))
      best = { wall: w, d, behind };
  }
  if (best === null) return null;
  const w = best.wall;
  const { start, end } = w.data.geometry;
  const side = cross(sub(end, start), sub(center, start)) >= 0 ? 'left' : 'right';
  const offset = Math.min(Math.max(0, offsetOfPoint(w, center)), wallLength(w.data.geometry));
  const face = wallFaceLines(w.data)[side];
  const u = sub(end, start);
  const L = Math.hypot(u.x, u.y);
  const point = add(face.start, { x: u.x / L, y: u.y / L }, offset);
  return { wall: w, side, offset, point };
}

// The breaker spaces a circuit takes: its own and, for 2 poles, the one two on (EZD-604 takenSpaces).
function takenOn(objects: readonly ModelObject[], panelId: string): Set<number> {
  const taken = new Set<number>();
  for (const o of objects) {
    if (o.type !== 'circuit' || lower(o.data.attributes.panel) !== lower(panelId)) continue;
    taken.add(o.data.attributes.space);
    if (o.data.attributes.poles === 2) taken.add(o.data.attributes.space + 2);
  }
  return taken;
}

/** The lowest space a circuit of `poles` can take on the panel; null when none is free. */
export function nextFreeSpace(
  objects: readonly ModelObject[],
  panel: Panel,
  poles: 1 | 2,
): number | null {
  const taken = takenOn(objects, panel.id);
  const spaces = panel.data.attributes.spaces;
  for (let s = 1; spaces === null || s + (poles === 2 ? 2 : 0) <= spaces; s++) {
    if (taken.has(s) || (poles === 2 && taken.has(s + 2))) continue;
    return s;
  }
  return null;
}

// The panel a created circuit goes on: the first panel fed by none (the main panel), else the first panel.
function panelOf(objects: readonly ModelObject[]): Panel | null {
  const panels = objects.filter((o): o is Panel => o.type === 'panel');
  return panels.find((p) => p.data.attributes.parentPanel === null) ?? panels[0] ?? null;
}

// The smallest breaker an appliance's circuit may take (NE4-014 / 422.10(A): not less than the appliance's marked
// rating, 125 % of it for a water heater), at least 15 A; a range, cooktop or wall oven of 8.75 kW or more at least 40 A (NE2-074 / 210.19(A)(3)).
export const CREATED_BREAKER_MIN = 15;
export const CREATED_RANGE_KW = 8750;
export const CREATED_RANGE_BREAKER_MIN = 40;
// With no electrical data (a gas range's igniter): EZD-604's new circuit, 20 A and 1 pole.
export const CREATED_CIRCUIT_DEFAULT = { breaker: 20, poles: 1 } as const;
// NE2-071 / 210.19(A)(1): 14 AWG copper on 15 A, 12 AWG on 20 A, 10 AWG on 30 A.
const WIRE_FOR: Readonly<Record<number, '14' | '12' | '10'>> = { 15: '14', 20: '12', 30: '10' };
const COOKING: ReadonlySet<string> = new Set(['range', 'cooktop', 'wall_oven']);
// NE4-014: a continuously loaded non-motor appliance at 125 % of its rating; a storage water heater is one (422.13).
export const CREATED_CONTINUOUS_FACTOR = 1.25;
const CONTINUOUS: ReadonlySet<string> = new Set(['water_heater']);

export function createdCircuitSize(
  electrical: CreatedItemsElectrical | null,
  applianceKind: string,
): { breaker: number; poles: 1 | 2; load: number; wire: '14' | '12' | '10' | null } {
  if (electrical === null)
    return {
      ...CREATED_CIRCUIT_DEFAULT,
      load: 0,
      wire: WIRE_FOR[CREATED_CIRCUIT_DEFAULT.breaker] ?? null,
    };
  const amps =
    (electrical.va / electrical.volts) *
    (CONTINUOUS.has(applianceKind) ? CREATED_CONTINUOUS_FACTOR : 1);
  const floor =
    COOKING.has(applianceKind) && electrical.va >= CREATED_RANGE_KW
      ? CREATED_RANGE_BREAKER_MIN
      : CREATED_BREAKER_MIN;
  const sizes = breakerSizes('nec2023');
  const breaker = sizes.find((s) => s >= floor && s >= amps) ?? sizes[sizes.length - 1]!;
  return {
    breaker,
    poles: electrical.volts === 240 ? 2 : 1,
    load: electrical.va,
    wire: WIRE_FOR[breaker] ?? null,
  };
}

const UTILITY_KIND = { water_supply: 'water', drain: 'drain', gas: 'gas' } as const;

/** The objects placing the appliance creates, in the order of its creates list. */
export function createdItems(input: CreatedItemsInput): ModelObject[] {
  const { appliance, creates, electrical, objects, status, newId } = input;
  const level = appliance.data.level;
  const behind = wallBehind(appliance, objects);
  const made: ModelObject[] = [];
  const device = (kind: DeviceKind, circuit: string | null): Device | null => {
    if (behind === null) return null;
    const height = defaultMountingHeight(kind, input.defaults);
    if (height === null) return null;
    return {
      id: newId(),
      type: 'device',
      data: {
        geometry: {
          host: {
            kind: 'wall',
            wallId: behind.wall.id,
            side: behind.side,
            offset: behind.offset,
            height,
          },
        },
        status,
        level,
        attributes: {
          kind,
          ...(circuit === null ? {} : { circuit }),
          sourceCabinetId: appliance.id,
        },
      },
    } as Device;
  };
  for (const { kind } of creates) {
    if (kind === 'circuit') {
      const panel = panelOf(objects);
      let circuitId: string | null = null;
      if (panel !== null) {
        const size = createdCircuitSize(electrical, appliance.data.attributes.kind);
        const space = nextFreeSpace([...objects, ...made], panel, size.poles);
        if (space !== null) {
          circuitId = newId();
          const circuit: Circuit = {
            id: circuitId,
            type: 'circuit',
            data: {
              status,
              level: panel.data.level,
              attributes: {
                panel: panel.id,
                space,
                poles: size.poles,
                name: input.circuitName,
                breaker: size.breaker,
                protection: null,
                dedicated: electrical?.dedicated ?? true,
                load: size.load,
                ...(size.wire === null ? {} : { wire: size.wire }),
                order: [],
                sourceCabinetId: appliance.id,
              },
            },
          } as Circuit;
          made.push(circuit);
        }
      }
      const r = device('receptacle_dedicated', circuitId);
      if (r !== null) {
        if (circuitId !== null) {
          const c = made.find((o) => o.id === circuitId) as Circuit;
          c.data.attributes.order = [r.id];
        }
        made.push(r);
      }
    } else if (kind === 'ice_maker_box') {
      const box = device('ice_maker_box', null);
      if (box !== null) made.push(box);
    } else {
      const point = behind?.point ?? appliance.data.geometry.center;
      const up: UtilityPoint = {
        id: newId(),
        type: 'utility_point',
        data: {
          geometry: { point: { x: point.x, y: point.y } },
          status,
          level,
          attributes: {
            kind: UTILITY_KIND[kind],
            volts: null,
            amps: null,
            servesObjectId: appliance.id,
            sourceCabinetId: appliance.id,
          },
        },
      };
      made.push(up);
    }
  }
  return made;
}

/** The sourceCabinetId an object's data names, or null. */
export function sourceCabinetIdOf(data: unknown): string | null {
  const a = (data as { attributes?: { sourceCabinetId?: unknown } } | null)?.attributes;
  return typeof a?.sourceCabinetId === 'string' ? a.sourceCabinetId : null;
}

/** The ids of every object whose sourceCabinetId is one of `sources`, `sources` themselves left out. */
export function createdItemIds(
  objects: Iterable<readonly [string, { data: unknown }]>,
  sources: Iterable<string>,
): string[] {
  const from = new Set([...sources].map(lower));
  if (from.size === 0) return [];
  const ids: string[] = [];
  for (const [id, v] of objects) {
    const s = sourceCabinetIdOf(v.data);
    if (s !== null && from.has(lower(s)) && !from.has(lower(id))) ids.push(id);
  }
  return ids;
}

/**
 * The created items that follow moved appliances: each device and utility point whose sourceCabinetId is a moved
 * fixture moves by as much as the fixture's centre did (a wall device slides along its wall, electrical/device-move.ts);
 * circuits stay. `before` is the model before the move; items in `skip` (moved themselves) are left as they were moved.
 */
export function createdItemsFollow(
  before: readonly ModelObject[],
  moved: readonly ModelObject[],
  skip: ReadonlySet<string> = new Set(),
): ModelObject[] {
  const was = new Map<string, Point>();
  for (const o of before) if (o.type === 'fixture') was.set(lower(o.id), o.data.geometry.center);
  const delta = new Map<string, Point>();
  for (const o of moved) {
    if (o.type !== 'fixture') continue;
    const from = was.get(lower(o.id));
    if (from === undefined) continue;
    const d = sub(o.data.geometry.center, from);
    if (d.x !== 0 || d.y !== 0) delta.set(lower(o.id), d);
  }
  if (delta.size === 0) return [];
  const out: ModelObject[] = [];
  for (const o of before) {
    if (skip.has(lower(o.id))) continue;
    const s = sourceCabinetIdOf(o.data);
    const d = s === null ? undefined : delta.get(lower(s));
    if (d === undefined) continue;
    if (o.type === 'device') {
      const next = moveDevicePlace(o, before, d);
      if (next !== null) out.push(next);
    } else if (o.type === 'utility_point') {
      out.push({
        ...o,
        data: { ...o.data, geometry: { point: add(o.data.geometry.point, d) } },
      });
    }
  }
  return out;
}
