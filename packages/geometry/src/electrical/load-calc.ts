// EZD-607 (09a "Electrical load calculation": "Standard method lines: general lighting by area, small-appliance
// circuits, laundry, demand factors, fixed appliances, dryer, ranges, larger of heating or cooling, total VA, amps at
// 240 V, compare to service rating"; 09a "Load calculation: worked example"; vault/build/assumptions.md EZD-607): the
// NEC Article 220 standard method as a pure function. It returns every line of the math in order, so E2.0 and the
// load calc inspector (EZD-608) print it line by line. Shared code: the browser runs it while the calc is on screen,
// the server re-runs it at send or issue (13b R8; 13a P3). Pure TypeScript: no DOM, no Node API.
//
// Rounding (assumptions EZD-607): every line is whole VA, half up, before it is summed; amps are VA x 10 / 240 half
// up to 0.1 A; percent of service is whole, half up. All of it in integer arithmetic, so 149.45 never lands on 149.4.
// EZD-615 (09a "Methods", "the five cases"; 09r; Q-0761; vault/build/assumptions/EZD-615.md): the optional method for
// an existing dwelling (220.83, `optionalLoadCalc`), the further Table 220.55 rows (column C by count, Note 1, Note 4),
// the EV charger by NEC edition, and pass/fail on exact VA (09r "Rounding (all methods)"). The cases are in
// load-calc-cases.ts.

import { LOAD_CALC_KINDS } from './load-calc-names';

// EZD-1602: the list is in load-calc-names.ts, so the object schema reads it without loading the calc.
export { LOAD_CALC_KINDS };
export type LoadCalcKind = (typeof LOAD_CALC_KINDS)[number];

export type LoadCalcLoad = {
  id: string;
  name: string;
  kind: LoadCalcKind;
  /** Appliance type for the default rating (EZD-614), e.g. "dishwasher". */
  applianceType?: string;
  /** The item's rating in VA; null when it has none (the default, then the calc error). */
  va: number | null;
  /**
   * EZD-1602 (S09:54 "load calc reads ratings from catalog specs first, then standard defaults"; assumptions EZD-607
   * "Rating order"): the catalog item the drawn object links. Its rating is read from `defaults` under
   * `catalog:<id>` (lower case), after the item's own `va` and before the appliance type's default.
   */
  catalogItemId?: string;
  /** A motor load, for the 25% largest-motor line. */
  motor?: boolean;
  /** EZD-615: the room a cooking appliance is in (Table 220.55 Note 4 groups a cooktop and ovens in one room). */
  room?: string;
  /** EZD-615: new heating or cooling puts 220.83 under (B); absent means existing (09r). */
  newLoad?: boolean;
  /** EZD-673: the drawn object the load is read from (a fixture or an EV charger), or the object a typed load names. */
  sourceObjectId?: string;
};

/** EZD-615: the NEC edition the calc follows; 2023 when not given (the EV charger line differs, NE4-008). */
export type NecEdition = 'nec2023' | 'nec2020';

export type LoadCalcInput = {
  /** Dwelling floor area, sq ft; null gives the calc error naming it. */
  floorAreaSqFt: number | null;
  smallApplianceCircuits: number;
  laundryCircuits: number;
  loads: readonly LoadCalcLoad[];
  /** Per-project rating overrides, VA by load id (EZD-608). */
  overrides?: Readonly<Record<string, number>>;
  /** Company appliance rating defaults, VA by appliance type (EZD-614). */
  defaults?: Readonly<Record<string, number>>;
  /**
   * The largest-motor line is editable (09a): a load id picks the motor; null leaves the line out; absent, the largest
   * motor load.
   */
  largestMotorId?: string | null;
  /** Service rating, amps; null: no comparison. */
  serviceAmps: number | null;
  /** EZD-615: absent is the 2023 NEC. */
  edition?: NecEdition;
};

export type LoadCalcLineKey =
  | 'general_lighting'
  | 'small_appliance'
  | 'laundry'
  | 'subtotal'
  | 'demand'
  | 'fixed_appliances'
  | 'dryer'
  | 'range'
  | 'heating_cooling'
  | 'largest_motor'
  | 'ev_charger'
  | 'other'
  | 'appliances'
  | 'pool'
  | 'pool_first'
  | 'pool_rest'
  | 'total';

/** One printed line: the NEC section, the numbers that went in, and its VA. */
export type LoadCalcLine = {
  key: LoadCalcLineKey;
  /** 2023 NEC section, e.g. "220.41"; empty for subtotal and total. */
  ref: string;
  va: number;
  /** The numbers the line is built from (sq ft, counts, sums, percents, the chosen load). */
  detail: Readonly<Record<string, number | string>>;
  /** Load ids the line is made of. */
  loads?: readonly string[];
};

export type LoadCalcError =
  | { code: 'missing_floor_area' }
  | { code: 'missing_rating'; loadId: string; name: string }
  | { code: 'range_unsupported'; loadIds: readonly string[] }
  | { code: 'unknown_motor'; loadId: string };

export type LoadCalcResult =
  | {
      ok: true;
      lines: readonly LoadCalcLine[];
      totalVa: number;
      /** Amps at 240 V in tenths (1,495 is 149.5 A), exact. */
      ampsTenths: number;
      amps: number;
      /** Null when no service rating is known. */
      service: {
        amps: number;
        percent: number;
        spareTenths: number;
        spareAmps: number;
        pass: boolean;
      } | null;
    }
  | { ok: false; errors: readonly LoadCalcError[] };

export const LOAD_CALC_VOLTS = 240;
/** 220.41: 3 VA per sq ft (2023 NEC). */
export const GENERAL_LIGHTING_VA_PER_SQFT = 3;
/** 220.52(A) and (B): 1,500 VA per circuit. */
export const BRANCH_CIRCUIT_VA = 1500;
/** 220.54: 5,000 VA minimum per dryer. */
export const DRYER_MIN_VA = 5000;
/** Table 220.55 column C, one range not over 12 kW. */
export const ONE_RANGE_COLUMN_C_VA = 8000;
/** 220.53: 500 VA or more each (09a "each rated 1/4 hp or 500 W or more"; no hp field). */
export const FIXED_APPLIANCE_MIN_VA = 500;
/** 220.57 under the 2023 NEC: the larger of nameplate or 7,200 VA (09a case 4; Q-0761). */
export const EV_CHARGER_MIN_VA = 7200;
/** Table 220.55 column C, 1 to 5 appliances over 1 3/4 kW (09r; Q-0761). */
export const RANGE_COLUMN_C_VA = [8000, 11000, 14000, 17000, 20000] as const;
/** Table 220.55: a cooking appliance of 1 3/4 kW or less counts at nameplate. */
export const COOKING_NAMEPLATE_MAX_VA = 1750;
/** Table 220.55 Note 1 runs from 12 kW to 27 kW. */
export const RANGE_NOTE_1_FROM_VA = 12000;
export const RANGE_MAX_VA = 27000;
/** 220.83: the first 8,000 VA of all other load at 100%, the rest at 40%. */
export const OPTIONAL_FIRST_VA = 8000;
export const OPTIONAL_REST_PERCENT = 40;

/** The EV charger's VA: the larger of nameplate or 7,200 under the 2023 NEC, nameplate under 2020 (NE4-008). */
export function evChargerVa(nameplate: number, edition: NecEdition = 'nec2023'): number {
  return edition === 'nec2020' ? nameplate : Math.max(nameplate, EV_CHARGER_MIN_VA);
}

/** 220.83 pool demand as whole VA: the first 8,000 at 100% plus the rest at 40%, half up. */
export function optionalPoolDemand(pool: number): { first: number; rest: number; restVa: number } {
  const p = wholeVa(pool);
  const first = Math.min(p, OPTIONAL_FIRST_VA);
  const rest = Math.max(p - OPTIONAL_FIRST_VA, 0);
  return { first, rest, restVa: divHalfUp(rest * OPTIONAL_REST_PERCENT, 100) };
}

type CookingItem = { va: number; ids: string[]; lone: boolean };

/**
 * Table 220.55 as 09r orders it: a cooktop and up to two wall ovens in one room become one range (Note 4); a lone
 * wall oven or cooktop, when it is the only cooking item, counts at nameplate; otherwise every item over 1 3/4 kW
 * takes column C by the count of items, with Note 1 (5% per kW over 12, half up) when one range is over 12 kW. Items
 * of 1 3/4 kW or less count at nameplate. More than 5 items, or a range over 27 kW: null (the calc error).
 */
export function cookingDemand(
  loads: readonly { id: string; va: number; applianceType?: string; room?: string }[],
): {
  va: number;
  nameplate: number;
  count: number;
  column: 'C' | 'nameplate';
  percent: number;
  kwOver: number;
} | null {
  const items: CookingItem[] = [];
  const used = new Set<string>();
  const rooms = new Set(loads.flatMap((l) => (l.room === undefined ? [] : [l.room])));
  for (const room of rooms) {
    const inRoom = loads.filter((l) => l.room === room);
    const cooktops = inRoom.filter((l) => l.applianceType === 'cooktop');
    const ovens = inRoom.filter((l) => l.applianceType === 'wall_oven');
    for (const c of cooktops) {
      const free = ovens.filter((o) => !used.has(o.id)).slice(0, 2);
      if (free.length === 0) break;
      const set = [c, ...free];
      for (const l of set) used.add(l.id);
      items.push({ va: set.reduce((a, l) => a + l.va, 0), ids: set.map((l) => l.id), lone: false });
    }
  }
  for (const l of loads)
    if (!used.has(l.id))
      items.push({
        va: l.va,
        ids: [l.id],
        lone: l.applianceType === 'cooktop' || l.applianceType === 'wall_oven',
      });
  const nameplate = loads.reduce((a, l) => a + l.va, 0);
  if (items.some((i) => i.va > RANGE_MAX_VA)) return null;
  if (items.length === 1 && (items[0]!.lone || items[0]!.va <= COOKING_NAMEPLATE_MAX_VA))
    return { va: items[0]!.va, nameplate, count: 1, column: 'nameplate', percent: 100, kwOver: 0 };
  const big = items.filter((i) => i.va > COOKING_NAMEPLATE_MAX_VA);
  const small = items.filter((i) => i.va <= COOKING_NAMEPLATE_MAX_VA);
  if (big.length > RANGE_COLUMN_C_VA.length) return null;
  let percent = 100;
  let kwOver = 0;
  if (big.length === 1 && big[0]!.va > RANGE_NOTE_1_FROM_VA) {
    kwOver = divHalfUp(big[0]!.va - RANGE_NOTE_1_FROM_VA, 1000);
    percent = 100 + 5 * kwOver;
  }
  const columnC =
    big.length === 0 ? 0 : divHalfUp(RANGE_COLUMN_C_VA[big.length - 1]! * percent, 100);
  return {
    va: columnC + small.reduce((a, i) => a + i.va, 0),
    nameplate,
    count: items.length,
    column: 'C',
    percent,
    kwOver,
  };
}

/** n / d rounded half up, for n >= 0 and d > 0 (integers). */
function divHalfUp(n: number, d: number): number {
  return Math.floor((2 * n + d) / (2 * d));
}

/** Whole VA, half up (assumptions EZD-607: each line to whole VA before summing). */
function wholeVa(x: number): number {
  return Math.floor(x + 0.5);
}

/** Table 220.45: first 3,000 VA at 100%, the next 117,000 at 35%, the rest at 25%, as a whole-VA line. */
export function lightingDemandVa(subtotal: number): number {
  const s = wholeVa(subtotal);
  const first = Math.min(s, 3000);
  const next = Math.min(Math.max(s - 3000, 0), 117000);
  const rest = Math.max(s - 120000, 0);
  return divHalfUp(first * 100 + next * 35 + rest * 25, 100);
}

/** Amps in tenths at 240 V, half up, exact on whole VA. */
export function ampsTenthsAt240(va: number): number {
  return divHalfUp(wholeVa(va) * 10, LOAD_CALC_VOLTS);
}

/**
 * A load's rating in whole VA, the same for both methods: the override, the item's own VA, then (EZD-1602) its catalog
 * item's rating, then the appliance type's default. None of them is a missing_rating error and null.
 */
function loadRating(input: LoadCalcInput, l: LoadCalcLoad, errors: LoadCalcError[]): number | null {
  const v =
    input.overrides?.[l.id] ??
    l.va ??
    (l.catalogItemId === undefined
      ? undefined
      : input.defaults?.[`catalog:${l.catalogItemId.toLowerCase()}`]) ??
    (l.applianceType === undefined ? undefined : input.defaults?.[l.applianceType]);
  if (v === undefined || v === null) {
    errors.push({ code: 'missing_rating', loadId: l.id, name: l.name });
    return null;
  }
  return wholeVa(v);
}

export function standardLoadCalc(input: LoadCalcInput): LoadCalcResult {
  const errors: LoadCalcError[] = [];
  const rating = (l: LoadCalcLoad) => loadRating(input, l, errors);
  if (input.floorAreaSqFt === null) errors.push({ code: 'missing_floor_area' });

  const rated = input.loads.map((l) => ({ load: l, va: rating(l) }));
  const of = (k: LoadCalcKind) => rated.filter((r) => r.load.kind === k);
  const sum = (rs: { va: number | null }[]) => rs.reduce((a, r) => a + (r.va ?? 0), 0);
  const ids = (rs: { load: LoadCalcLoad }[]) => rs.map((r) => r.load.id);

  const ranges = of('range');
  // EZD-615: the Table 220.55 rows of 09r; more than 5 items or a range over 27 kW is the calc error naming the line.
  const cooking =
    ranges.length === 0 || ranges.some((r) => r.va === null)
      ? null
      : cookingDemand(
          ranges.map((r) => ({
            id: r.load.id,
            va: r.va as number,
            ...(r.load.applianceType === undefined ? {} : { applianceType: r.load.applianceType }),
            ...(r.load.room === undefined ? {} : { room: r.load.room }),
          })),
        );
  if (ranges.length > 0 && cooking === null && ranges.every((r) => r.va !== null))
    errors.push({ code: 'range_unsupported', loadIds: ids(ranges) });

  const motors = rated.filter((r) => r.load.motor === true);
  let motor: (typeof rated)[number] | undefined;
  if (input.largestMotorId === null) {
    motor = undefined;
  } else if (input.largestMotorId !== undefined) {
    motor = rated.find((r) => r.load.id === input.largestMotorId);
    if (motor === undefined) errors.push({ code: 'unknown_motor', loadId: input.largestMotorId });
  } else {
    for (const r of motors) if (motor === undefined || (r.va ?? 0) > (motor.va ?? 0)) motor = r;
  }

  if (errors.length > 0) return { ok: false, errors };

  const area = input.floorAreaSqFt as number;
  const lines: LoadCalcLine[] = [];
  const lighting = wholeVa(area * GENERAL_LIGHTING_VA_PER_SQFT);
  lines.push({
    key: 'general_lighting',
    ref: '220.41',
    va: lighting,
    detail: { sqft: area, vaPerSqft: GENERAL_LIGHTING_VA_PER_SQFT },
  });
  const small = input.smallApplianceCircuits * BRANCH_CIRCUIT_VA;
  lines.push({
    key: 'small_appliance',
    ref: '220.52(A)',
    va: small,
    detail: { circuits: input.smallApplianceCircuits, vaEach: BRANCH_CIRCUIT_VA },
  });
  const laundry = input.laundryCircuits * BRANCH_CIRCUIT_VA;
  lines.push({
    key: 'laundry',
    ref: '220.52(B)',
    va: laundry,
    detail: { circuits: input.laundryCircuits, vaEach: BRANCH_CIRCUIT_VA },
  });
  const subtotal = lighting + small + laundry;
  lines.push({ key: 'subtotal', ref: '', va: subtotal, detail: {} });
  const demand = lightingDemandVa(subtotal);
  lines.push({
    key: 'demand',
    ref: 'Table 220.45',
    va: demand,
    detail: {
      first: Math.min(subtotal, 3000),
      firstPercent: 100,
      next: Math.min(Math.max(subtotal - 3000, 0), 117000),
      nextPercent: 35,
      rest: Math.max(subtotal - 120000, 0),
      restPercent: 25,
    },
  });

  const fixed = of('fixed_appliance');
  if (fixed.length > 0) {
    const fixedSum = sum(fixed);
    // 220.53: 75% with four or more fastened in place, each 500 W or more; otherwise 100% (assumptions EZD-607).
    const percent =
      fixed.length >= 4 && fixed.every((r) => (r.va ?? 0) >= FIXED_APPLIANCE_MIN_VA) ? 75 : 100;
    lines.push({
      key: 'fixed_appliances',
      ref: '220.53',
      va: divHalfUp(fixedSum * percent, 100),
      detail: { sum: fixedSum, count: fixed.length, percent },
      loads: ids(fixed),
    });
  }

  const dryers = of('dryer');
  if (dryers.length > 0) {
    const va = dryers.reduce((a, r) => a + Math.max(r.va ?? 0, DRYER_MIN_VA), 0);
    lines.push({
      key: 'dryer',
      ref: '220.54',
      va,
      detail: { count: dryers.length, minimum: DRYER_MIN_VA, nameplate: sum(dryers) },
      loads: ids(dryers),
    });
  }

  if (cooking !== null) {
    lines.push({
      key: 'range',
      ref: cooking.column === 'C' ? 'Table 220.55' : '220.55',
      va: cooking.va,
      detail: {
        nameplate: cooking.nameplate,
        column: cooking.column,
        count: cooking.count,
        percent: cooking.percent,
        kwOver: cooking.kwOver,
      },
      loads: ids(ranges),
    });
  }

  const heating = of('heating');
  const cooling = of('cooling');
  if (heating.length > 0 || cooling.length > 0) {
    const h = sum(heating);
    const c = sum(cooling);
    const heatingWins = h >= c;
    lines.push({
      key: 'heating_cooling',
      ref: '220.60',
      va: Math.max(h, c),
      detail: { heating: h, cooling: c, used: heatingWins ? 'heating' : 'cooling' },
      loads: ids(heatingWins ? heating : cooling),
    });
  }

  if (motor !== undefined) {
    const mva = motor.va ?? 0;
    lines.push({
      key: 'largest_motor',
      ref: '220.50',
      va: divHalfUp(mva * 25, 100),
      detail: { motorVa: mva, percent: 25, loadId: motor.load.id },
      loads: [motor.load.id],
    });
  }

  const ev = of('ev_charger');
  if (ev.length > 0) {
    lines.push({
      key: 'ev_charger',
      ref: '220.57',
      va: ev.reduce((a, r) => a + evChargerVa(r.va ?? 0, input.edition), 0),
      detail: {
        count: ev.length,
        minimum: input.edition === 'nec2020' ? 0 : EV_CHARGER_MIN_VA,
        nameplate: sum(ev),
      },
      loads: ids(ev),
    });
  }

  const other = of('other');
  if (other.length > 0)
    lines.push({
      key: 'other',
      ref: '220.14',
      va: sum(other),
      detail: { count: other.length },
      loads: ids(other),
    });

  // The total starts at the demand line: lighting, small-appliance and laundry are inside it.
  const totalVa = lines
    .slice(lines.findIndex((l) => l.key === 'demand'))
    .reduce((a, l) => a + l.va, 0);
  lines.push({ key: 'total', ref: '', va: totalVa, detail: {} });
  return finish(lines, totalVa, input.serviceAmps);
}

/** Total, amps and the service comparison; pass on exact VA, total VA ≤ service × 240 (09r "Rounding"). */
function finish(
  lines: LoadCalcLine[],
  totalVa: number,
  serviceAmps: number | null,
): Extract<LoadCalcResult, { ok: true }> {
  const ampsTenths = ampsTenthsAt240(totalVa);
  let service: Extract<LoadCalcResult, { ok: true }>['service'] = null;
  if (serviceAmps !== null && serviceAmps > 0) {
    const s = serviceAmps;
    const spareTenths = s * 10 - ampsTenths;
    service = {
      amps: s,
      percent: divHalfUp(ampsTenths * 10, s),
      spareTenths,
      spareAmps: spareTenths / 10,
      pass: totalVa <= s * LOAD_CALC_VOLTS,
    };
  }
  return { ok: true, lines, totalVa, ampsTenths, amps: ampsTenths / 10, service };
}

/**
 * EZD-615: the optional method for an existing dwelling, 220.83 (09r; Q-0761). The pool ("all other load") is
 * general lighting at 3 VA per sq ft, 1,500 VA per small-appliance and laundry circuit and the nameplate of every
 * appliance, with no 220.45, 220.53, 220.54 or 220.55 demand and no 25% motor line; the first 8,000 VA at 100% and the
 * rest at 40%. (A) with no new heating or cooling, existing heating and cooling both go in the pool; (B) with new
 * heating or cooling, the larger of heating or cooling at 100% outside the pool. The EV charger is at 100% outside
 * the pool. The largest-motor choice is not used.
 */
export function optionalLoadCalc(input: LoadCalcInput): LoadCalcResult {
  const errors: LoadCalcError[] = [];
  const rating = (l: LoadCalcLoad) => loadRating(input, l, errors);
  if (input.floorAreaSqFt === null) errors.push({ code: 'missing_floor_area' });
  const rated = input.loads.map((l) => ({ load: l, va: rating(l) }));
  if (errors.length > 0) return { ok: false, errors };

  const sum = (rs: { va: number | null }[]) => rs.reduce((a, r) => a + (r.va ?? 0), 0);
  const ids = (rs: { load: LoadCalcLoad }[]) => rs.map((r) => r.load.id);
  const hvac = (r: (typeof rated)[number]) =>
    r.load.kind === 'heating' || r.load.kind === 'cooling';
  const appliances = rated.filter((r) => !hvac(r) && r.load.kind !== 'ev_charger');
  const heating = rated.filter((r) => r.load.kind === 'heating');
  const cooling = rated.filter((r) => r.load.kind === 'cooling');
  const ev = rated.filter((r) => r.load.kind === 'ev_charger');
  const newHvac = rated.some((r) => hvac(r) && r.load.newLoad === true);

  const area = input.floorAreaSqFt as number;
  const lines: LoadCalcLine[] = [];
  const lighting = wholeVa(area * GENERAL_LIGHTING_VA_PER_SQFT);
  lines.push({
    key: 'general_lighting',
    ref: '220.83',
    va: lighting,
    detail: { sqft: area, vaPerSqft: GENERAL_LIGHTING_VA_PER_SQFT },
  });
  const small = input.smallApplianceCircuits * BRANCH_CIRCUIT_VA;
  lines.push({
    key: 'small_appliance',
    ref: '220.83',
    va: small,
    detail: { circuits: input.smallApplianceCircuits, vaEach: BRANCH_CIRCUIT_VA },
  });
  const laundry = input.laundryCircuits * BRANCH_CIRCUIT_VA;
  lines.push({
    key: 'laundry',
    ref: '220.83',
    va: laundry,
    detail: { circuits: input.laundryCircuits, vaEach: BRANCH_CIRCUIT_VA },
  });
  let pool = lighting + small + laundry;
  if (appliances.length > 0) {
    const va = sum(appliances);
    pool += va;
    lines.push({
      key: 'appliances',
      ref: '220.83',
      va,
      detail: { count: appliances.length },
      loads: ids(appliances),
    });
  }
  const h = sum(heating);
  const c = sum(cooling);
  if (!newHvac && (heating.length > 0 || cooling.length > 0)) {
    pool += h + c;
    lines.push({
      key: 'heating_cooling',
      ref: '220.83(A)',
      va: h + c,
      detail: { heating: h, cooling: c, used: 'both' },
      loads: ids([...heating, ...cooling]),
    });
  }
  lines.push({ key: 'pool', ref: '220.83', va: pool, detail: {} });
  const d = optionalPoolDemand(pool);
  lines.push({
    key: 'pool_first',
    ref: '220.83',
    va: d.first,
    detail: { first: OPTIONAL_FIRST_VA, percent: 100 },
  });
  lines.push({
    key: 'pool_rest',
    ref: '220.83',
    va: d.restVa,
    detail: { rest: d.rest, percent: OPTIONAL_REST_PERCENT },
  });
  let totalVa = d.first + d.restVa;
  if (newHvac) {
    const heatingWins = h >= c;
    const va = Math.max(h, c);
    totalVa += va;
    lines.push({
      key: 'heating_cooling',
      ref: '220.83(B)',
      va,
      detail: { heating: h, cooling: c, used: heatingWins ? 'heating' : 'cooling' },
      loads: ids(heatingWins ? heating : cooling),
    });
  }
  if (ev.length > 0) {
    const va = ev.reduce((a, r) => a + evChargerVa(r.va ?? 0, input.edition), 0);
    totalVa += va;
    lines.push({
      key: 'ev_charger',
      ref: '220.57',
      va,
      detail: {
        count: ev.length,
        minimum: input.edition === 'nec2020' ? 0 : EV_CHARGER_MIN_VA,
        nameplate: sum(ev),
      },
      loads: ids(ev),
    });
  }
  lines.push({ key: 'total', ref: '', va: totalVa, detail: {} });
  return finish(lines, totalVa, input.serviceAmps);
}
