// EZD-614 (S15e Controls "Appliance rating defaults | Fallback ratings (volts, amps or VA) per appliance type when a
// catalog item lacks specs | Owner enters (Round 24)"; S09:54 "load calc reads ratings from catalog specs first, then
// standard defaults"; Q-0766; assumptions EZD-614): the company's appliance rating defaults as the Settings card edits
// them and as the load calc reads them. Pure: no DOM, no server.
// EZD-640 (Q-0181; Q-0766; Q-0770; 09s): the list is also the common loads list: the seed rows, the types they add, a
// custom load the company adds, and the calc kind the load calc picker places each type on.
import type { LoadCalcKind } from '@ezdraft/geometry/electrical';

/**
 * The appliance types a default can be entered for: the ids the load calc looks a default up by (existing-panel.ts
 * dwellingLoads: the EZD-234 appliance fixture kinds and the panel's existing `ac`), plus microwave and wall oven
 * (assumptions EZD-614 "Appliance types"; EZD-665). In the order the Add list offers them.
 */
export const APPLIANCE_TYPES = [
  'range',
  'cooktop',
  'wall_oven',
  'microwave',
  'hood',
  'dishwasher',
  'disposal',
  'refrigerator',
  'washer',
  'dryer',
  'water_heater',
  'ac',
  // EZD-640 (Q-0770; 09s rows 12, 14, 15, 16): the types the common loads seed adds.
  'heat_strips',
  'ev_charger_32',
  'ev_charger_48',
  'pool_pump',
] as const;
export type ApplianceType = (typeof APPLIANCE_TYPES)[number];

// EZD-640 (Q-0181 "the user can add new ones"; Q-0766 "every company can edit, add and delete rows"; assumptions
// EZD-640): a load the company adds that is none of the types above. Its type id is `custom_` and a random tag, so it
// can be added again and again (the list holds one row per type) and an id is never handed to a second load: a project
// that picked a load the company has since deleted shows the missing rating, never another load's value. The calc
// counts it as other load (220.14).
export const CUSTOM_TYPE_PREFIX = 'custom_';
const CUSTOM_TYPE = /^custom_[a-z0-9]{1,32}$/;
export function isCustomType(v: unknown): v is string {
  return typeof v === 'string' && CUSTOM_TYPE.test(v);
}
/** A new custom type id: `custom_` and 10 random base-36 characters, not one in `used`. */
export function nextCustomType(
  used: readonly string[],
  random: () => number = Math.random,
): string {
  const taken = new Set(used);
  for (;;) {
    let tag = '';
    for (let i = 0; i < 10; i++) tag += Math.floor(random() * 36).toString(36);
    const id = `${CUSTOM_TYPE_PREFIX}${tag}`;
    if (!taken.has(id)) return id;
  }
}
/** A type the list may hold: a known appliance type or a custom load. */
export function isLoadType(v: unknown): v is string {
  return isApplianceType(v) || isCustomType(v);
}

/**
 * EZD-640 (09s "Type (calc kind)" column; Q-0770; assumptions EZD-607 "Which fixtures make which lines", EZD-640):
 * the load calc line a common load is placed on when picked, and whether it is a motor (the 25% largest-motor line).
 * Refrigerator and clothes washer are for reference only (09s Rules: the small-appliance and laundry circuits cover
 * them), so they are not offered in the load calc picker.
 */
export const APPLIANCE_LOAD_KINDS: Readonly<
  Record<ApplianceType, { kind: LoadCalcKind; motor?: true } | 'reference'>
> = {
  range: { kind: 'range' },
  cooktop: { kind: 'range' },
  wall_oven: { kind: 'range' },
  microwave: { kind: 'fixed_appliance' },
  hood: { kind: 'fixed_appliance' },
  dishwasher: { kind: 'fixed_appliance' },
  disposal: { kind: 'fixed_appliance', motor: true },
  refrigerator: 'reference',
  washer: 'reference',
  dryer: { kind: 'dryer' },
  water_heater: { kind: 'fixed_appliance' },
  ac: { kind: 'cooling', motor: true },
  heat_strips: { kind: 'heating' },
  ev_charger_32: { kind: 'ev_charger' },
  ev_charger_48: { kind: 'ev_charger' },
  pool_pump: { kind: 'other', motor: true },
};

/** The calc kind of a type: its entry above, `other` for a custom load; null for reference rows and unknown types. */
export function loadKindOf(type: string): { kind: LoadCalcKind; motor?: true } | null {
  if (isCustomType(type)) return { kind: 'other' };
  if (!isApplianceType(type)) return null;
  const k = APPLIANCE_LOAD_KINDS[type];
  return k === 'reference' ? null : k;
}

/**
 * EZD-640 (09s Seed rows; Q-0770): the common loads every new company starts with, as the seed migration writes them
 * (supabase/migrations/*_common_loads_seed.sql). The load calc uses it only to tag a line whose rating is still a
 * seed value as not yet verified (09s Rules); test fixtures never read it.
 */
export const COMMON_LOADS_SEED: readonly ApplianceRating[] = [
  { applianceType: 'range', name: 'Range', volts: 240, amps: 48.75 },
  { applianceType: 'cooktop', name: 'Cooktop, 30"', volts: 240, amps: 30.8 },
  { applianceType: 'wall_oven', name: 'Wall oven, 30" single', volts: 240, amps: 15.4 },
  { applianceType: 'microwave', name: 'Microwave, over the range', volts: 120, amps: 14 },
  { applianceType: 'hood', name: 'Range hood', volts: 120, amps: 2.5 },
  { applianceType: 'refrigerator', name: 'Refrigerator (reference only)', volts: 120, amps: 6.5 },
  { applianceType: 'dishwasher', name: 'Dishwasher', volts: 120, amps: 10 },
  { applianceType: 'disposal', name: 'Disposal, 1/2 hp', volts: 120, amps: 6.3 },
  { applianceType: 'washer', name: 'Clothes washer (reference only)', volts: 120, amps: 10 },
  { applianceType: 'dryer', name: 'Dryer, electric', volts: 240, amps: 22.5 },
  { applianceType: 'water_heater', name: 'Water heater, 50 gal', volts: 240, amps: 18.75 },
  { applianceType: 'heat_strips', name: 'Heat strips, 10 kW', volts: 240, amps: 41.7 },
  { applianceType: 'ac', name: 'A/C or heat pump, 3 ton', volts: 240, amps: 17.5 },
  { applianceType: 'ev_charger_32', name: 'EV charger, 32 A', volts: 240, amps: 32 },
  { applianceType: 'ev_charger_48', name: 'EV charger, 48 A', volts: 240, amps: 48 },
  { applianceType: 'pool_pump', name: 'Pool pump, 1.5 hp', volts: 240, amps: 10 },
];

/** The seed's VA by type, for the not-yet-verified tag. */
export const COMMON_LOADS_SEED_VA: Readonly<Record<string, number>> = Object.freeze(
  Object.fromEntries(COMMON_LOADS_SEED.map((r) => [r.applianceType, ratingVa(r)])),
);

/** Volts are 120 or 240 (09b:35; Q-0704; 09s Rules). */
export const APPLIANCE_VOLTS = [120, 240] as const;
export const APPLIANCE_NAME_MAX = 80;
/** The amps column holds up to 1,000 A in hundredths (migration appliance_rating_default). */
export const APPLIANCE_AMPS_MAX = 1000;
export const APPLIANCE_ROWS_MAX = 200;

export type ApplianceRating = {
  /** The id the load calc looks up, e.g. "dishwasher". */
  applianceType: string;
  name: string;
  volts: number;
  amps: number;
};

export function isApplianceType(v: unknown): v is ApplianceType {
  return typeof v === 'string' && (APPLIANCE_TYPES as readonly string[]).includes(v);
}

/** VA = volts x amps (09s Rules), exact to the hundredth amp. */
export function ratingVa(r: Pick<ApplianceRating, 'volts' | 'amps'>): number {
  return (r.volts * Math.round(r.amps * 100)) / 100;
}

/** The load calc's `defaults`: VA by appliance type (packages/geometry electrical/load-calc.ts). */
export function defaultsVaMap(rows: readonly ApplianceRating[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) out[r.applianceType] = ratingVa(r);
  return out;
}

/** Amps as typed: a number above 0 and at most 1,000 with at most two decimals; null otherwise. */
export function parseAmps(text: string): number | null {
  const s = text.trim();
  if (!/^\d+(\.\d{1,2})?$|^\.\d{1,2}$/.test(s)) return null;
  const n = Number(s);
  return n > 0 && n <= APPLIANCE_AMPS_MAX ? n : null;
}

function validRow(r: unknown): r is ApplianceRating {
  if (typeof r !== 'object' || r === null || Array.isArray(r)) return false;
  const o = r as Record<string, unknown>;
  const keys = Object.keys(o);
  if (keys.length !== 4 || !['applianceType', 'name', 'volts', 'amps'].every((k) => k in o))
    return false;
  return (
    isLoadType(o.applianceType) &&
    typeof o.name === 'string' &&
    o.name.trim().length > 0 &&
    o.name.length <= APPLIANCE_NAME_MAX &&
    (APPLIANCE_VOLTS as readonly unknown[]).includes(o.volts) &&
    typeof o.amps === 'number' &&
    Number.isFinite(o.amps) &&
    o.amps > 0 &&
    o.amps <= APPLIANCE_AMPS_MAX &&
    Math.abs(o.amps * 100 - Math.round(o.amps * 100)) < 1e-6
  );
}

/** The PUT body `{ rows: ApplianceRating[] }`: every row valid, each type once; null when refused. */
export function parseApplianceRatingsBody(body: unknown): ApplianceRating[] | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  if (Object.keys(b).length !== 1 || !Array.isArray(b.rows)) return null;
  if (b.rows.length > APPLIANCE_ROWS_MAX || !b.rows.every(validRow)) return null;
  const rows = b.rows as ApplianceRating[];
  if (new Set(rows.map((r) => r.applianceType)).size !== rows.length) return null;
  return rows.map((r) => ({
    applianceType: r.applianceType,
    name: r.name.trim(),
    volts: r.volts,
    amps: r.amps,
  }));
}

/** Rows in the Add list's order, unknown types last by name. */
export function sortRatings(rows: readonly ApplianceRating[]): ApplianceRating[] {
  const rank = (t: string) => {
    const i = (APPLIANCE_TYPES as readonly string[]).indexOf(t);
    return i < 0 ? APPLIANCE_TYPES.length : i;
  };
  return [...rows].sort(
    (a, b) => rank(a.applianceType) - rank(b.applianceType) || a.name.localeCompare(b.name),
  );
}
