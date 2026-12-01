// EZD-620 (phase-06 EZD-620 "the alteration level (1, 2 or 3) computed from the work area as a share of the building
// area"; catalog EB-004, EB-018, EB-019, EB-020; Q-0787; vault/build/assumptions/EZD-620.md Settled row 2;
// AC-EZD-620-2): the FBC Existing Building alteration level.
// - Work area: the rooms holding a New or Demo wall, door or window (reconfigured rooms), found by the same rules as
//   the alteration scope (./scope.ts roomLocator).
// - Building area: every room on every floor.
// - No reconfigured room: Level 1. Work area at most 50 % of the building area: Level 2. Over 50 %: Level 3.
// Areas are each room's whole square feet, as its label shows (rooms/area.ts roomAreaSqFt), so the cover sheet's
// "Work area {a} SF of {b} SF ({p}%)" (Q-0787, EZD-619) prints the same numbers the check used.
import { roomAreaSqFt } from '../rooms/area';
import type { ModelDocument, ModelObject } from '../schema';
import { climateZoneOf, isHvhzCounty } from './project-data';
import { roomLocator } from './scope';

export type AlterationLevel = 1 | 2 | 3;

export type WorkArea = {
  /** Square feet of the reconfigured rooms. */
  workAreaSqFt: number;
  /** Square feet of every room on every floor. */
  buildingAreaSqFt: number;
  /** Work area as a percent of the building area; 0 with no rooms. */
  percent: number;
  level: AlterationLevel;
  /** The reconfigured rooms' ids. */
  roomIds: string[];
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function reconfigures(object: ModelObject): boolean {
  if (object.type !== 'wall' && object.type !== 'opening') return false;
  const data = object.data as unknown;
  const status = isRecord(data) ? data.status : null;
  return status === 'new' || status === 'demo';
}

export function workArea(model: ModelDocument): WorkArea {
  const rooms = model.objects.filter(
    (o): o is Extract<ModelObject, { type: 'room' }> => o.type === 'room',
  );
  const locate = roomLocator(model);
  const work = new Set<string>();
  for (const o of model.objects) {
    if (!reconfigures(o)) continue;
    for (const r of locate(o)) work.add(r.id.toLowerCase());
  }
  let buildingAreaSqFt = 0;
  let workAreaSqFt = 0;
  const roomIds: string[] = [];
  for (const r of rooms) {
    const sf = roomAreaSqFt(r.data.geometry.boundary);
    buildingAreaSqFt += sf;
    if (work.has(r.id.toLowerCase())) {
      workAreaSqFt += sf;
      roomIds.push(r.id);
    }
  }
  const percent = buildingAreaSqFt === 0 ? 0 : (workAreaSqFt / buildingAreaSqFt) * 100;
  const level: AlterationLevel =
    roomIds.length === 0 ? 1 : workAreaSqFt * 2 > buildingAreaSqFt ? 3 : 2;
  return { workAreaSqFt, buildingAreaSqFt, percent, level, roomIds };
}

export function alterationLevel(model: ModelDocument): AlterationLevel {
  return workArea(model).level;
}

/**
 * The project values the rules read (RuleContext.project): the stored project code fields, plus the climate zone and
 * HVHZ flag from the county and the alteration level from the plan. A value not known is absent, so a rule that needs
 * it reports it as not set.
 */
export function codeProjectValues(
  stored: Readonly<Record<string, unknown>>,
  model: ModelDocument,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(stored)) if (v !== null && v !== undefined) out[k] = v;
  const county = typeof stored.county === 'string' ? stored.county : null;
  const zone = climateZoneOf(county);
  const hvhz = isHvhzCounty(county);
  if (zone !== null) out.climate_zone = zone;
  if (hvhz !== null) out.hvhz = hvhz;
  out.alteration_level = alterationLevel(model);
  return out;
}
