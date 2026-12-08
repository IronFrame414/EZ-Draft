// EZD-608 (S06 Controls "Load calc line rows | Inspector | Each line of the math with its basis (e.g. "2,450 sf x 3",
// "T220.55 col C"). | Read only. Appliance values from catalog item specs first, else standard defaults (editable).",
// "Appliance rating override (not in mockup) | Inspector, click a load calc line | Edit the default rating for that
// appliance. | Edit model. Marked as overridden.", "Service bar | Inspector, under total | Shows % of service used and
// spare amps. | Read only. Pill "200A OK" at top. Green below the warning threshold, amber at or above it, red above
// 100% of service."; S06 Validation "Load warning threshold (% of service) is a company setting under Defaults; amber
// at or above it, red above 100%"; S06 Decisions 7; board S06Electrical "Panel load calc"; AC-EZD-608-1, -2;
// vault/build/assumptions/EZD-608.md): what the load calc inspector shows for the main panel, and the one change an
// override or a circuit count writes. Pure: no React.
// EZD-615 (S06 Controls "Optional method toggle ... Off: NEC 220 standard method. On: optional method for existing
// dwellings. | Edit model. Available for every case.", "Load calc case select"; S06 Decisions 10, 11; 09a the five
// cases; 09r; vault/build/assumptions/EZD-615.md): the view carries the stored method and case and the case's result,
// and two more changes write them.
import {
  parseStoredObject,
  type PanelLoadCalc,
} from '@ezdraft/geometry';
import { evChargerMissing, isLoadEvCharger } from '@ezdraft/geometry/electrical';
import type {
  CaseError,
  LoadCalcCase,
  LoadCalcError,
  LoadCalcLine,
  LoadCalcLineKey,
  LoadCalcLoad,
  LoadCalcMethod,
  NecEdition,
} from '@ezdraft/geometry/electrical';
import {
  COMMON_LOADS_SEED_VA,
  loadKindOf,
  type ApplianceRating,
} from '../../lib/appliance-ratings/ratings';
import type { MessageKey } from '../../server/messages/catalog';
import type { Change, Objects } from '../model/patches';
import { sameId } from '../shared/ids';
import { panelRows } from './electrical';
import { dwellingLoads, panelLoadCalc, panelLoadCase } from './existing-panel';

/**
 * The inputs a panel with no stored load calc is worked out with (assumptions EZD-607: the calc form starts the
 * small-appliance and laundry counts at the 220.52 minimum, 2 and 1; the floor area comes from the rooms). Written to
 * the panel with the first edit made here.
 */
export const LOAD_CALC_START: PanelLoadCalc = Object.freeze({
  method: 'standard',
  floorAreaSqFt: null,
  smallApplianceCircuits: 2,
  laundryCircuits: 1,
  loads: [],
  overrides: {},
}) as PanelLoadCalc;

/** The company's "Load warning (% of service)" from the open project's Defaults; null while Not set. */
export const loadWarningThreshold = (d: Readonly<Record<string, unknown>>): number | null => {
  const v = d['load_warning_threshold'];
  return typeof v === 'number' ? v : null;
};

export type ServiceLevel = 'ok' | 'amber' | 'red';

/** n / d rounded half up, for n >= 0 and d > 0 (the engine's rounding of the percent of service). */
const divHalfUp = (n: number, d: number) => Math.floor((2 * n + d) / (2 * d));

/**
 * The service bar's colour (S06; Settled EZD-608): red above 100% of service; amber at or above the threshold; green
 * otherwise, and with no threshold green up to 100%. Red is worked on the exact amps (tenths), so 100.4% is red though
 * it prints as 100%; amber on the whole percent shown beside the bar, so "75% of 200A service" meets a 75% threshold.
 */
export function serviceLevel(
  ampsTenths: number,
  serviceAmps: number,
  threshold: number | null,
): ServiceLevel {
  if (ampsTenths > serviceAmps * 10) return 'red';
  if (threshold !== null && divHalfUp(ampsTenths * 10, serviceAmps) >= threshold) return 'amber';
  return 'ok';
}

/** A load's name: a message key with no values, or the text typed for it. */
export type LoadName = { key: MessageKey } | { text: string };

export type LoadRow = {
  id: string;
  name: LoadName;
  /** The rating the calc uses: the override, else the item's own, else the company default; null with none. */
  va: number | null;
  overridden: boolean;
  /**
   * EZD-640 (09s Rules "Every load-calc line built from a seed row shows the not yet verified tag"): the rating is the
   * company default and still the common loads seed value for its type.
   */
  fromSeed: boolean;
  /** EZD-640: a load picked from the common loads (a `loadCalc.loads[]` entry), which can be taken out again. */
  picked: boolean;
};

export type LineText = { key: MessageKey; values?: Readonly<Record<string, string | number>> };

export type LineRow = {
  key: LoadCalcLineKey;
  label: LineText;
  basis: LineText | null;
  va: number;
  /** The loads the line is made of; a line with loads opens to edit their ratings. */
  loads: readonly LoadRow[];
  overridden: boolean;
  /** EZD-640: a load on the line is rated from a common loads seed value (09s Rules). */
  unverified: boolean;
  /** The small-appliance and laundry lines: the circuit count typed for it. */
  count?: { field: CountField; value: number };
  /** A rule above the line (board: after Laundry, the lines that sum into the demand). */
  ruleAbove: boolean;
};

export type CountField = 'smallApplianceCircuits' | 'laundryCircuits';

export type ServiceView = {
  amps: number;
  percent: number;
  /** Spare amps in tenths; negative when over. */
  spareTenths: number;
  level: ServiceLevel;
  /** The bar's fill, 0 to 100. */
  fill: number;
};

/** EZD-615: the picked case's outcome, under the totals. */
export type CaseView =
  | { case: LoadCalcCase; state: 'missing'; inputs: readonly CaseInputKey[] }
  | {
      case: LoadCalcCase;
      state: 'done';
      /** Pass or fail; null for case 2 and 3, which size rather than check. */
      pass: boolean | null;
      /** Case 2: the next service size, null above 400 A. */
      nextServiceAmps?: number | null;
      /** Case 3: the feeder amps (tenths) and its breaker, null above 400 A. */
      feeder?: { ampsTenths: number; breakerAmps: number | null };
      /** Cases 1 and 5. */
      spaces?: { open: number; needed: number; pass: boolean };
      /** Case 5: "No change in load; service unchanged". */
      noChange?: boolean;
    };

export type CaseInputKey = Extract<CaseError, { code: 'missing_case_input' }>['input'];

type Picked = { method: LoadCalcMethod; loadCase: LoadCalcCase | null };

export type LoadCalcView =
  | { state: 'no_panel' }
  | ({
      state: 'error';
      panelId: string;
      errors: readonly LoadCalcError[];
      names: ReadonlyMap<string, LoadName>;
      /**
       * EZD-640: the loads picked from the common loads, so a picked load whose common load was deleted (its rating
       * missing) can be taken out from the error line.
       */
      pickedIds: ReadonlySet<string>;
      /**
       * EZD-673 (Settled EZD-673 "EV charger line value": "with no Output amps the calc error names Output amps"): a
       * drawn EV charger with no rating names the field it lacks, Output amps first, then Volts.
       */
      evMissing: ReadonlyMap<string, 'outputAmps' | 'volts'>;
      /** EZD-615: case 5 has no calc, so its outcome shows even when the calc has an error. */
      caseView: CaseView | null;
    } & Picked)
  | ({
      state: 'done';
      panelId: string;
      caseView: CaseView | null;
      lines: readonly LineRow[];
      totalVa: number;
      ampsTenths: number;
      service: ServiceView | null;
      threshold: number | null;
    } & Picked);

type PanelAttrs = { loadCalc?: PanelLoadCalc; [k: string]: unknown };

function findPanel(objects: Objects, panelId: string): [string, PanelAttrs] | null {
  for (const [k, v] of objects)
    if (v.type === 'panel' && sameId(k, panelId))
      return [k, (v.data as { attributes: PanelAttrs }).attributes];
  return null;
}

/** The panel's stored load calc inputs, or the start values while it has none. */
export function storedLoadCalc(objects: Objects, panelId: string): PanelLoadCalc {
  return findPanel(objects, panelId)?.[1].loadCalc ?? LOAD_CALC_START;
}

// The drawn fixture kinds that make loads (existing-panel.ts FIXTURE_LOAD), named as the fixture list names them.
const FIXTURE_NAME: Readonly<Record<string, MessageKey>> = {
  dishwasher: 'office.electrical.load_calc.load.dishwasher',
  disposal: 'office.electrical.load_calc.load.disposal',
  water_heater: 'office.electrical.load_calc.load.water_heater',
  dryer: 'office.electrical.load_calc.load.dryer',
  range: 'office.electrical.load_calc.load.range',
  cooktop: 'office.electrical.load_calc.load.cooktop',
  // EZD-673: the microwave and wall oven fixtures and the EV charger device.
  microwave: 'office.electrical.load_calc.load.microwave',
  wall_oven: 'office.electrical.load_calc.load.wall_oven',
  ev_charger: 'office.electrical.load_calc.load.ev_charger',
};
// The panel's existing large appliances (EZD-606), named as the Existing panel dialog names them.
const PANEL_NAME: Readonly<Record<string, MessageKey>> = {
  range: 'office.electrical.existing.appliance.range',
  dryer: 'office.electrical.existing.appliance.dryer',
  ac: 'office.electrical.existing.appliance.ac',
  water_heater: 'office.electrical.existing.appliance.water_heater',
};

/** A drawn fixture's load is named by its kind, a panel appliance by its kind, a typed load by its own name. */
function loadName(load: LoadCalcLoad, typed: ReadonlySet<string>): LoadName {
  if (typed.has(load.id)) return { text: load.name };
  const names = load.id.startsWith('panel:') ? PANEL_NAME : FIXTURE_NAME;
  return Object.hasOwn(names, load.name) ? { key: names[load.name]! } : { text: load.name };
}

const LABEL: Readonly<Record<Exclude<LoadCalcLineKey, 'subtotal' | 'total'>, MessageKey>> = {
  general_lighting: 'office.electrical.load_calc.line.general_lighting',
  small_appliance: 'office.electrical.load_calc.line.small_appliance',
  laundry: 'office.electrical.load_calc.line.laundry',
  demand: 'office.electrical.load_calc.line.demand',
  fixed_appliances: 'office.electrical.load_calc.line.fixed_appliances',
  dryer: 'office.electrical.load_calc.line.dryer',
  range: 'office.electrical.load_calc.line.range',
  heating_cooling: 'office.electrical.load_calc.line.heating_cooling',
  largest_motor: 'office.electrical.load_calc.line.largest_motor',
  ev_charger: 'office.electrical.load_calc.line.ev_charger',
  other: 'office.electrical.load_calc.line.other',
  appliances: 'office.electrical.load_calc.line.appliances',
  pool: 'office.electrical.load_calc.line.pool',
  pool_first: 'office.electrical.load_calc.line.pool_first',
  pool_rest: 'office.electrical.load_calc.line.pool_rest',
};

const num = (v: number | string | undefined): number => (typeof v === 'number' ? v : 0);

/** The basis printed after a line's label (board S06Electrical), with its numbers still raw. */
function basisOf(line: LoadCalcLine): LineText | null {
  const d = line.detail;
  switch (line.key) {
    case 'general_lighting':
      return {
        key: 'office.electrical.load_calc.basis.area',
        values: { sqft: num(d.sqft), each: num(d.vaPerSqft) },
      };
    case 'small_appliance':
      return {
        key: 'office.electrical.load_calc.basis.circuits',
        values: { count: num(d.circuits), each: num(d.vaEach) },
      };
    case 'demand':
      if (num(d.rest) > 0) return { key: 'office.electrical.load_calc.basis.demand_3' };
      if (num(d.next) > 0) return { key: 'office.electrical.load_calc.basis.demand_2' };
      return { key: 'office.electrical.load_calc.basis.demand_1' };
    case 'fixed_appliances':
      return {
        key: 'office.electrical.load_calc.basis.percent_of',
        values: { sum: num(d.sum), percent: num(d.percent) },
      };
    case 'appliances':
      return { key: 'office.electrical.load_calc.basis.nameplate', values: { count: num(d.count) } };
    case 'pool':
    case 'pool_first':
    case 'pool_rest':
      return { key: 'office.electrical.load_calc.basis.ref', values: { ref: line.ref } };
    case 'range':
      return d.column === 'C'
        ? { key: 'office.electrical.load_calc.basis.range_column_c' }
        : { key: 'office.electrical.load_calc.basis.ref', values: { ref: line.ref } };
    case 'dryer':
    case 'heating_cooling':
    case 'ev_charger':
    case 'other':
      return { key: 'office.electrical.load_calc.basis.ref', values: { ref: line.ref } };
    default:
      return null;
  }
}

function labelOf(line: LoadCalcLine): LineText {
  const key = LABEL[line.key as keyof typeof LABEL];
  if (line.key === 'range') {
    // EZD-615: more than one cooking item (Table 220.55 by count) is named by its count.
    if (num(line.detail.count) > 1)
      return { key: 'office.electrical.load_calc.line.cooking', values: { count: num(line.detail.count) } };
    return { key, values: { kw: num(line.detail.nameplate) / 1000 } };
  }
  if (line.key === 'heating_cooling' && line.detail.used === 'both')
    return { key: 'office.electrical.load_calc.line.heating_and_cooling' };
  return { key };
}

/**
 * The inspector's view of the main panel's load calc (the one the status bar and E2.0 show), worked out in the browser
 * from the model, the company's appliance rating defaults and the Defaults threshold.
 */
export function loadCalcView(
  objects: Objects,
  defaults: Readonly<Record<string, number>>,
  threshold: number | null,
  edition?: NecEdition,
): LoadCalcView {
  const main = panelRows(objects)[0];
  if (main === undefined) return { state: 'no_panel' };
  const panelId = main.id;
  const stored = storedLoadCalc(objects, panelId);
  const result = panelLoadCalc(objects, panelId, defaults, LOAD_CALC_START, edition);
  const loads = dwellingLoads(objects, panelId, stored);
  const typed = new Set(stored.loads.map((l) => l.id));
  const names = new Map(loads.map((l) => [l.id, loadName(l, typed)]));
  if (result === null) return { state: 'no_panel' };
  const picked: Picked = { method: stored.method, loadCase: stored.case ?? null };
  const caseView = caseViewOf(panelLoadCase(objects, panelId, defaults, LOAD_CALC_START, edition));
  if (!result.ok)
    return {
      state: 'error',
      panelId,
      errors: result.errors,
      names,
      pickedIds: typed,
      evMissing: evMissingOf(objects),
      caseView,
      ...picked,
    };

  const byId = new Map(loads.map((l) => [l.id, l]));
  const overrides = stored.overrides;
  const loadRow = (id: string): LoadRow => {
    const l = byId.get(id);
    const own = Object.hasOwn(overrides, id) ? overrides[id]! : undefined;
    const type = l?.applianceType;
    // EZD-1602: the linked catalog item's rating comes before the company default, as in the calc.
    const item =
      own === undefined && (l?.va ?? null) === null && l?.catalogItemId !== undefined
        ? defaults[`catalog:${l.catalogItemId.toLowerCase()}`]
        : undefined;
    const fallback =
      own === undefined && (l?.va ?? null) === null && item === undefined && type !== undefined
        ? defaults[type]
        : undefined;
    const va = own ?? l?.va ?? item ?? fallback ?? null;
    return {
      id,
      name: names.get(id) ?? { text: id },
      va,
      overridden: own !== undefined,
      fromSeed:
        fallback !== undefined && type !== undefined && COMMON_LOADS_SEED_VA[type] === fallback,
      picked: typed.has(id),
    };
  };

  const lines: LineRow[] = [];
  for (const line of result.lines) {
    // The board prints no subtotal row: a rule above Demand stands for it. The total has its own row.
    if (line.key === 'subtotal' || line.key === 'total') continue;
    const rows = (line.loads ?? []).map(loadRow);
    const row: LineRow = {
      key: line.key,
      label: labelOf(line),
      basis: basisOf(line),
      va: line.va,
      loads: rows,
      overridden: rows.some((r) => r.overridden),
      unverified: rows.some((r) => r.fromSeed),
      ruleAbove: line.key === 'demand',
    };
    if (line.key === 'small_appliance')
      row.count = { field: 'smallApplianceCircuits', value: stored.smallApplianceCircuits };
    if (line.key === 'laundry')
      row.count = { field: 'laundryCircuits', value: stored.laundryCircuits };
    lines.push(row);
  }

  let service: ServiceView | null = null;
  if (result.service !== null) {
    const s = result.service;
    service = {
      amps: s.amps,
      percent: s.percent,
      spareTenths: s.spareTenths,
      level: serviceLevel(result.ampsTenths, s.amps, threshold),
      fill: Math.min(100, Math.max(0, s.percent)),
    };
  }
  return {
    state: 'done',
    panelId,
    ...picked,
    caseView,
    lines,
    totalVa: result.totalVa,
    ampsTenths: result.ampsTenths,
    service,
    threshold,
  };
}

/** EZD-673: each drawn EV charger (not demolished) that lacks Output amps or Volts, by id, and the field it lacks. */
function evMissingOf(objects: Objects): Map<string, 'outputAmps' | 'volts'> {
  const out = new Map<string, 'outputAmps' | 'volts'>();
  for (const [id, v] of objects) {
    if (!isLoadEvCharger({ id, type: v.type, data: v.data })) continue;
    const field = evChargerMissing((v.data as { attributes: Record<string, unknown> }).attributes);
    if (field !== null) out.set(id, field);
  }
  return out;
}

/** The case's outcome for the inspector; null with no case, or when the calc itself has an error (shown above). */
function caseViewOf(r: ReturnType<typeof panelLoadCase>): CaseView | null {
  if (r === null) return null;
  if (!r.ok) {
    const inputs = r.errors.flatMap((e) => (e.code === 'missing_case_input' ? [e.input] : []));
    return inputs.length === r.errors.length ? { case: r.case, state: 'missing', inputs } : null;
  }
  switch (r.case) {
    case 'circuits_added':
      return { case: r.case, state: 'done', pass: r.pass, spaces: r.spaces };
    case 'service_upgrade':
      return { case: r.case, state: 'done', pass: null, nextServiceAmps: r.nextServiceAmps };
    case 'subpanel_feeder':
      return {
        case: r.case,
        state: 'done',
        pass: null,
        feeder: { ampsTenths: r.calc.ampsTenths, breakerAmps: r.breakerAmps },
      };
    case 'large_add':
      return { case: r.case, state: 'done', pass: r.pass };
    case 'like_for_like':
      return { case: r.case, state: 'done', pass: r.pass, spaces: r.spaces, noChange: true };
  }
}

/** One change to the panel's stored load calc (the start values first when it has none); null when not valid. */
function loadCalcChange(
  objects: Objects,
  panelId: string,
  edit: (calc: PanelLoadCalc) => PanelLoadCalc,
): Change | null {
  let key: string | null = null;
  for (const [k, v] of objects) if (v.type === 'panel' && sameId(k, panelId)) key = k;
  if (key === null) return null;
  const value = objects.get(key)!;
  const data = value.data as { attributes: PanelAttrs };
  const calc = edit(data.attributes.loadCalc ?? { ...LOAD_CALC_START, loads: [], overrides: {} });
  const next = { ...data, attributes: { ...data.attributes, loadCalc: calc } };
  if (!parseStoredObject({ id: key, type: 'panel', schema_version: value.schemaVersion, data: next }).ok)
    return null;
  return { id: key, value: { ...value, data: next } };
}

/**
 * The appliance rating override (S06; Settled EZD-608): only that load in this project, stored in
 * `loadCalc.overrides`; the company default is not changed. Null clears it.
 */
export function overrideChange(
  objects: Objects,
  panelId: string,
  loadId: string,
  va: number | null,
): Change | null {
  if (va !== null && !(Number.isFinite(va) && va > 0)) return null;
  return loadCalcChange(objects, panelId, (calc) => {
    const overrides = { ...calc.overrides };
    if (va === null) delete overrides[loadId];
    else overrides[loadId] = Math.round(va);
    return { ...calc, overrides };
  });
}

/** The small-appliance or laundry circuit count (assumptions EZD-607), a whole number 0 or more. */
export function countChange(
  objects: Objects,
  panelId: string,
  field: CountField,
  count: number,
): Change | null {
  if (!Number.isInteger(count) || count < 0) return null;
  return loadCalcChange(objects, panelId, (calc) => ({ ...calc, [field]: count }));
}

/** EZD-615: the Optional method toggle (S06): Off the standard method, On the optional method (220.83). */
export function methodChange(objects: Objects, panelId: string, method: LoadCalcMethod): Change | null {
  return loadCalcChange(objects, panelId, (calc) => ({ ...calc, method }));
}

/** EZD-615: the Load calc case select (S06); null clears the case. */
export function caseChange(objects: Objects, panelId: string, loadCase: LoadCalcCase | null): Change | null {
  return loadCalcChange(objects, panelId, (calc) => {
    const rest = { ...calc };
    delete rest.case;
    return loadCase === null ? rest : { ...rest, case: loadCase };
  });
}

/** EZD-640: the id a picked common load gets: `common:{type}:{n}`, the first n not in use. */
export function pickedLoadId(calc: Pick<PanelLoadCalc, 'loads'>, type: string): string {
  const used = new Set(calc.loads.map((l) => l.id));
  let n = 1;
  while (used.has(`common:${type}:${n}`)) n++;
  return `common:${type}:${n}`;
}

/**
 * EZD-640 (Q-0181 "the load calculation picks from this list"; Q-0766; AC-EZD-640-2, -3): the load calc picker adds a
 * common load to the panel's load calc as a typed load. It stores the type and no rating (`va: null`), so the calc
 * reads the company's current value each time: an edited common load is used by the next calculation. Null for a
 * reference-only or unknown type, or when the load calc would not be valid (200 loads at most).
 */
export function addLoadChange(
  objects: Objects,
  panelId: string,
  rating: Pick<ApplianceRating, 'applianceType' | 'name'>,
): Change | null {
  const kind = loadKindOf(rating.applianceType);
  if (kind === null) return null;
  return loadCalcChange(objects, panelId, (calc) => ({
    ...calc,
    loads: [
      ...calc.loads,
      {
        id: pickedLoadId(calc, rating.applianceType),
        name: rating.name,
        kind: kind.kind,
        applianceType: rating.applianceType,
        va: null,
        ...(kind.motor ? { motor: true } : {}),
      },
    ],
  }));
}

/** EZD-640: takes a picked load out again, with its override and the largest-motor pick when it was this load. */
export function removeLoadChange(objects: Objects, panelId: string, loadId: string): Change | null {
  return loadCalcChange(objects, panelId, (calc) => {
    if (!calc.loads.some((l) => l.id === loadId)) return calc;
    const overrides = { ...calc.overrides };
    delete overrides[loadId];
    const next: PanelLoadCalc = {
      ...calc,
      loads: calc.loads.filter((l) => l.id !== loadId),
      overrides,
    };
    if (next.largestMotorId === loadId) delete next.largestMotorId;
    return next;
  });
}
