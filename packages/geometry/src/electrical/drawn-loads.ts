// EZD-673 (Q-0791; phase-58 EZD-673; 09a Inputs "square footage (from rooms) ... fixed appliances from catalog ratings
// (fallback to editable standard defaults), existing panel data and circuits, existing large appliances"; 09r Note 4;
// vault/build/assumptions/EZD-673.md): the load calc's reading of the drawn objects, in one place for both readers
// (app/src/editor/electrical/existing-panel.ts for the inspector and E2.0, and the code check's
// code-check/rules/nec-100-230-4/load-calc.ts, which editor code may not enter). Pure: no DOM, no Node API.
//
// - Drawn fixtures: dishwasher, disposal, water heater, microwave (fixed appliances), dryer, range, cooktop and wall
//   oven (the range line). A cooking fixture carries the room holding its centre, so Table 220.55 Note 4 joins a
//   cooktop and up to two wall ovens in one room into one range (09r R2, R7).
// - Drawn EV chargers: an ev_charger line at Output amps times Volts (Settled EZD-673 "EV charger line value"); the
//   calc takes the larger of that or 7,200 VA under the 2023 NEC (NE4-008, Q-0761). No appliance type, so the common
//   loads' EV rows are never read for a drawn charger.
// - Each load's id and sourceObjectId are the drawn object's id: the line carries its source object.
// - Floor area: the drawn rooms, a Porch or lanai left out (NE2-134: open porches are not dwelling floor area).
import { pointInRing, roomAreaSqFt } from '../rooms/area';
import type { Point } from '../schema';
import type { LoadCalcKind, LoadCalcLoad } from './load-calc';

/** A stored object as both readers hold it: its id, type and data. */
export type DrawnObject = { readonly id: string; readonly type: string; readonly data: unknown };

type Mapping = { kind: LoadCalcKind; motor?: boolean };

/**
 * Fixture kinds that make load calc lines (assumptions EZD-607 "Which fixtures make which lines"; EZD-673 adds
 * microwave and wall oven). Refrigerator and washer are left out (09a).
 */
export const DRAWN_FIXTURE_LOADS: Readonly<Record<string, Mapping>> = {
  dishwasher: { kind: 'fixed_appliance' },
  disposal: { kind: 'fixed_appliance', motor: true },
  water_heater: { kind: 'fixed_appliance' },
  microwave: { kind: 'fixed_appliance' },
  dryer: { kind: 'dryer' },
  range: { kind: 'range' },
  cooktop: { kind: 'range' },
  wall_oven: { kind: 'range' },
};

/** The panel's existing large appliances (EZD-606); `ac` is cooling and a motor. */
export const PANEL_APPLIANCE_LOADS: Readonly<Record<string, Mapping>> = {
  range: { kind: 'range' },
  dryer: { kind: 'dryer' },
  ac: { kind: 'cooling', motor: true },
  water_heater: { kind: 'fixed_appliance' },
};

/** The fixture kinds that stand for a panel appliance kind: a drawn one replaces the panel entry. */
export const PANEL_APPLIANCE_FIXTURES: Readonly<Record<string, readonly string[]>> = {
  range: ['range', 'cooktop', 'wall_oven'],
  dryer: ['dryer'],
  ac: [],
  water_heater: ['water_heater'],
};

/** Room types whose area is not dwelling floor area for 220.41 (NE2-134: open porches). */
export const FLOOR_AREA_LEFT_OUT: readonly string[] = ['porch_lanai'];

const lower = (s: string) => s.toLowerCase();

type Data = {
  status?: string;
  level?: string;
  geometry?: { boundary?: Point[]; center?: Point; point?: Point };
  attributes?: Record<string, unknown>;
};
const dataOf = (o: DrawnObject): Data => (o.data ?? {}) as Data;

/** The sum of the drawn rooms' areas, sq ft, demolished rooms and Porch or lanai rooms left out; null with none. */
export function drawnFloorAreaSqFt(objects: Iterable<DrawnObject>): number | null {
  let sum = 0;
  let any = false;
  for (const o of objects) {
    if (o.type !== 'room') continue;
    const d = dataOf(o);
    if (d.status === 'demo' || d.geometry?.boundary === undefined) continue;
    const type = d.attributes?.['roomType'];
    if (typeof type === 'string' && FLOOR_AREA_LEFT_OUT.includes(type)) continue;
    sum += roomAreaSqFt(d.geometry.boundary);
    any = true;
  }
  return any ? sum : null;
}

/** An EV charger's VA from its fields: Output amps times Volts; null when either is not given. */
export function evChargerNameplateVa(attributes: Readonly<Record<string, unknown>>): number | null {
  const amps = attributes['outputAmps'];
  const volts = attributes['volts'];
  return typeof amps === 'number' && typeof volts === 'number' ? amps * volts : null;
}

/** The field an EV charger's load lacks, Output amps first; null when it has both. */
export function evChargerMissing(
  attributes: Readonly<Record<string, unknown>>,
): 'outputAmps' | 'volts' | null {
  if (typeof attributes['outputAmps'] !== 'number') return 'outputAmps';
  if (typeof attributes['volts'] !== 'number') return 'volts';
  return null;
}

/** True for the drawn EV charger device that makes a load (not demolished). */
export function isLoadEvCharger(o: DrawnObject): boolean {
  if (o.type !== 'device') return false;
  const d = dataOf(o);
  return d.status !== 'demo' && d.attributes?.['kind'] === 'ev_charger';
}

/**
 * The loads of the drawn objects, in stored order: fixtures that make lines and EV chargers, demolished ones left out,
 * those whose id is in `replaced` (lower case: a typed load's sourceObjectId) left out. `drawnKinds` is every fixture
 * kind drawn, replaced or not, so a panel appliance of that kind gives way.
 */
export function drawnLoads(
  objects: Iterable<DrawnObject>,
  replaced: ReadonlySet<string>,
): { loads: LoadCalcLoad[]; drawnKinds: Set<string> } {
  const all = [...objects];
  const rooms = all.filter((o) => o.type === 'room' && dataOf(o).status !== 'demo');
  const roomAt = (p: Point | undefined, level: string | undefined): string | undefined => {
    if (p === undefined || level === undefined) return undefined;
    const r = rooms.find((o) => {
      const d = dataOf(o);
      return (
        typeof d.level === 'string' &&
        lower(d.level) === lower(level) &&
        d.geometry?.boundary !== undefined &&
        pointInRing(p, d.geometry.boundary)
      );
    });
    return r === undefined ? undefined : lower(r.id);
  };

  const loads: LoadCalcLoad[] = [];
  const drawnKinds = new Set<string>();
  for (const o of all) {
    const d = dataOf(o);
    if (d.status === 'demo') continue;
    if (o.type === 'fixture') {
      const kind = d.attributes?.['kind'];
      if (typeof kind !== 'string') continue;
      const map = DRAWN_FIXTURE_LOADS[kind];
      if (map === undefined) continue;
      drawnKinds.add(kind);
      if (replaced.has(lower(o.id))) continue;
      const catalog = d.attributes?.['catalogItemId'];
      const room = map.kind === 'range' ? roomAt(d.geometry?.center, d.level) : undefined;
      loads.push({
        id: o.id,
        name: kind,
        kind: map.kind,
        applianceType: kind,
        va: null,
        sourceObjectId: o.id,
        // EZD-1602: a fixture placed from the catalog rates from its item first (the calc's catalog step).
        ...(typeof catalog === 'string' ? { catalogItemId: catalog } : {}),
        ...(map.motor ? { motor: true } : {}),
        ...(room === undefined ? {} : { room }),
      });
    } else if (isLoadEvCharger(o)) {
      if (replaced.has(lower(o.id))) continue;
      loads.push({
        id: o.id,
        name: 'ev_charger',
        kind: 'ev_charger',
        va: evChargerNameplateVa(d.attributes ?? {}),
        sourceObjectId: o.id,
      });
    }
  }
  return { loads, drawnKinds };
}
