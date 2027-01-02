// EZD-1611a (09i Takeoff rules; S19 Decision 3 "Takeoff recomputes in the browser from the working copy"; P3; EZD-235b
// serveJobs): the takeoff job a pooled worker runs on the working version's stored objects, and the settings it reads
// from Defaults (the project's copy of the waste factors first, then the company's, Q-0697 03). An object that does
// not parse is left out, as the plan leaves it out. The Takeoff screen (EZD-1613) starts the worker.
// EZD-1611b: the job runs the whole takeoff (room finishes, then countertops, cabinets, fixtures, devices and wire), and
// reads the countertop waste and the wire slack too.
// EZD-1611c: and the ACT waste, main spacing, hanger wire spacing and minimum border (the ACT lines). The server's
// takeoff_snapshot job reads its settings through takeoffSettingsFrom too, so a sent version's takeoff uses the same
// numbers the panel shows.
// EZD-3102: and the backsplash height.
// EZD-3106: and the plank (LVP) waste, the diagonal floor tile waste and the stud spacing.
// EZD-3109: and the header table (rows that do not read as the Defaults check them are left out: none set).
// EZD-3111: and the box type each catalog item names (boxTypeByItem).
// EZD-2242: and each placed catalog item's takeoff items (takeoffItemsByItem).
// EZD-3097: the input may name a scope, `all` (every object that is not Demo, the default) or `new` (New objects
// only); anything else reads as all.
// EZD-3134: the input may carry `selections`, the project's selections' names and kinds by id (never their data, links
// or prices); a row that is not a name and a known kind is left out. Without it there are no Selections lines.
import { parseStoredObject, type ModelObject, type StoredObject } from '@ezdraft/geometry';
import {
  BACKSPLASH_SET_HEIGHT_IN,
  TAKEOFF_BOX_TYPES,
  TAKEOFF_ITEM_LINE_UNITS,
  TAKEOFF_SELECTION_KINDS,
  takeoff,
  type TakeoffAllSettings,
  type TakeoffAnyLine,
  type TakeoffBoxType,
  type TakeoffCatalogItem,
  type TakeoffScope,
  type TakeoffSelectionInfo,
  type TakeoffSelections,
} from '@ezdraft/geometry/takeoff';
import {
  DRYWALL_SHEET_SQ_FT,
  HEADER_TABLE_KEY,
  STUD_SPACING_DEFAULT_IN,
  STUD_SPACING_KEY,
  WASTE_TILE_DIAGONAL_KEY,
} from '../lib/defaults/registry';

export const TAKEOFF_JOB = 'takeoff';

export type TakeoffJobInput = {
  objects: readonly StoredObject[];
  settings: TakeoffAllSettings;
  scope?: TakeoffScope;
  selections?: TakeoffSelections;
};

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// EZD-3109: the header table's rows { width, size }, when every row has a width above 0 and a size and the widths
// rise (the Defaults check, values.ts); anything else reads as no table, so every header is not set.
export function headerTableOf(v: unknown): { width: number; size: string }[] {
  if (!Array.isArray(v)) return [];
  const out: { width: number; size: string }[] = [];
  for (const r of v as unknown[]) {
    if (!isRecord(r)) return [];
    const width = num(r.width);
    const size = typeof r.size === 'string' ? r.size.trim() : '';
    if (width === null || width <= 0 || size === '') return [];
    if (out.length > 0 && !(width > out[out.length - 1]!.width)) return [];
    out.push({ width, size });
  }
  return out;
}

// The takeoff's numbers from the effective Defaults; a waste or pattern the owner has not entered stays null.
export function takeoffSettingsFrom(read: (key: string) => unknown): TakeoffAllSettings {
  const positive = (key: string, fallback: number) => {
    const v = num(read(key));
    return v !== null && v > 0 ? v : fallback;
  };
  return {
    waste: {
      tile: num(read('waste_tile')),
      drywall: num(read('waste_drywall')),
      paint: num(read('waste_paint')),
      trim: num(read('waste_trim')),
    },
    pattern: {
      straight: num(read('pattern_straight')),
      diagonal: num(read('pattern_diagonal')),
      herringbone: num(read('pattern_herringbone')),
    },
    // The formulas table's numbers stand in only when a value is missing or not usable.
    tileBoxSqFt: positive('tile_box_coverage', 10),
    drywallSheetSqFt: (() => {
      const sheet = read('drywall_sheet');
      return typeof sheet === 'string' && Object.hasOwn(DRYWALL_SHEET_SQ_FT, sheet)
        ? DRYWALL_SHEET_SQ_FT[sheet]!
        : 32;
    })(),
    paintCoats: positive('paint_coats', 2),
    paintSqFtPerGallon: positive('paint_coverage', 350),
    plankWaste: num(read('waste_lvp')),
    tileDiagonalWaste: num(read(WASTE_TILE_DIAGONAL_KEY)),
    studSpacingIn: positive(STUD_SPACING_KEY, STUD_SPACING_DEFAULT_IN),
    headerTable: headerTableOf(read(HEADER_TABLE_KEY)),
    countertopWaste: num(read('waste_countertop')),
    // 09i Wire "Slack 15%"; 0 is a usable slack.
    wireSlack: (() => {
      const v = num(read('wire_slack'));
      return v !== null && v >= 0 ? v : 15;
    })(),
    // EZD-3102: the backsplash height above the counter where no wall cabinet is above (18").
    backsplashHeightIn: positive('backsplash_height', BACKSPLASH_SET_HEIGHT_IN),
    // 09i ACT rows: waste 5% (null when not entered), mains and hanger wire at 4 ft.
    actWaste: num(read('act_waste')),
    actMainSpacingIn: positive('act_main_spacing', 48),
    hangerSpacingIn: positive('hanger_wire_spacing', 48),
    actMinBorder: (() => {
      const v = read('act_min_border');
      return typeof v === 'string' ? v : '1/2';
    })(),
  };
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

// EZD-2179: SF per box by catalog item (lower-case id) from the items' install specs; values that are not numbers
// above 0 are left out, so those items use the Defaults coverage.
export function tileBoxSqFtByItemOf(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isRecord(v)) return out;
  for (const [id, sf] of Object.entries(v)) {
    const n = num(sf);
    if (n !== null && n > 0) out[id.toLowerCase()] = n;
  }
  return out;
}

// EZD-3111: the box type by catalog item (lower-case id); a value that is not a box type is left out, so that item's
// devices take the box their host gives.
export function boxTypeByItemOf(v: unknown): Record<string, TakeoffBoxType> {
  const out: Record<string, TakeoffBoxType> = {};
  if (!isRecord(v)) return out;
  for (const [id, t] of Object.entries(v))
    if ((TAKEOFF_BOX_TYPES as readonly unknown[]).includes(t))
      out[id.toLowerCase()] = t as TakeoffBoxType;
  return out;
}

// EZD-2242: each catalog item's takeoff items by lower-case id; an entry that is not a name, a unit (EA, LF, SF) and a
// quantity above 0 is left out, and an item with none left is left out.
export function takeoffItemsByItemOf(v: unknown): Record<string, TakeoffCatalogItem[]> {
  const out: Record<string, TakeoffCatalogItem[]> = {};
  if (!isRecord(v)) return out;
  for (const [id, list] of Object.entries(v)) {
    if (!Array.isArray(list)) continue;
    const items: TakeoffCatalogItem[] = [];
    for (const e of list as unknown[]) {
      if (!isRecord(e) || typeof e.name !== 'string' || e.name.trim() === '') continue;
      const quantity = num(e.quantity);
      if (quantity === null || quantity <= 0) continue;
      if (!(TAKEOFF_ITEM_LINE_UNITS as readonly unknown[]).includes(e.unit)) continue;
      items.push({ name: e.name, unit: e.unit as TakeoffCatalogItem['unit'], quantity });
    }
    if (items.length > 0) out[id.toLowerCase()] = items;
  }
  return out;
}

// EZD-3106: exported so a test can check that every setting sent with a job reaches the takeoff.
export function readSettings(v: unknown): TakeoffAllSettings {
  if (!isRecord(v) || !isRecord(v.waste) || !isRecord(v.pattern)) throw new Error('takeoff_input');
  const waste = v.waste;
  const pattern = v.pattern;
  return {
    ...readDefaults(v, waste, pattern),
    tileBoxSqFtByItem: tileBoxSqFtByItemOf(v.tileBoxSqFtByItem),
    // EZD-3111: sent only when some catalog item names its own box type.
    ...(isRecord(v.boxTypeByItem) ? { boxTypeByItem: boxTypeByItemOf(v.boxTypeByItem) } : {}),
    // EZD-2242: sent only when some catalog item the model places has takeoff items.
    ...(isRecord(v.takeoffItemsByItem)
      ? { takeoffItemsByItem: takeoffItemsByItemOf(v.takeoffItemsByItem) }
      : {}),
  };
}

function readDefaults(
  v: Record<string, unknown>,
  waste: Record<string, unknown>,
  pattern: Record<string, unknown>,
): TakeoffAllSettings {
  return takeoffSettingsFrom((key) => {
    if (key === 'waste_countertop') return v.countertopWaste;
    if (key === 'wire_slack') return v.wireSlack;
    if (key === 'backsplash_height') return v.backsplashHeightIn;
    if (key === 'act_waste') return v.actWaste;
    if (key === 'act_main_spacing') return v.actMainSpacingIn;
    if (key === 'hanger_wire_spacing') return v.hangerSpacingIn;
    if (key === 'act_min_border') return v.actMinBorder;
    if (key === 'waste_lvp') return v.plankWaste;
    if (key === WASTE_TILE_DIAGONAL_KEY) return v.tileDiagonalWaste;
    if (key === STUD_SPACING_KEY) return v.studSpacingIn;
    if (key === HEADER_TABLE_KEY) return v.headerTable;
    if (key.startsWith('waste_')) return waste[key.slice('waste_'.length)];
    if (key.startsWith('pattern_')) return pattern[key.slice('pattern_'.length)];
    if (key === 'drywall_sheet') {
      const sf = v.drywallSheetSqFt;
      return Object.keys(DRYWALL_SHEET_SQ_FT).find((k) => DRYWALL_SHEET_SQ_FT[k] === sf) ?? null;
    }
    const field = {
      tile_box_coverage: 'tileBoxSqFt',
      paint_coats: 'paintCoats',
      paint_coverage: 'paintSqFtPerGallon',
    }[key];
    return field === undefined ? null : v[field];
  });
}

// EZD-3134: the selections map the job reads: each id's name and kind only; anything else is left out.
export function takeoffSelectionsOf(v: unknown): Record<string, TakeoffSelectionInfo> {
  const out: Record<string, TakeoffSelectionInfo> = {};
  if (!isRecord(v)) return out;
  for (const [id, row] of Object.entries(v)) {
    if (!isRecord(row) || typeof row.name !== 'string') continue;
    const kind = (TAKEOFF_SELECTION_KINDS as readonly unknown[]).includes(row.kind)
      ? (row.kind as TakeoffSelectionInfo['kind'])
      : null;
    if (kind !== null) out[id.toLowerCase()] = { name: row.name, kind };
  }
  return out;
}

export function runTakeoff(input: unknown): TakeoffAnyLine[] {
  if (!isRecord(input) || !Array.isArray(input.objects)) throw new Error('takeoff_input');
  const settings = readSettings(input.settings);
  const objects: ModelObject[] = [];
  for (const stored of input.objects as unknown[]) {
    if (!isRecord(stored)) continue;
    const parsed = parseStoredObject(stored as StoredObject);
    if (parsed.ok) objects.push(parsed.object);
  }
  return takeoff(objects, settings, {
    scope: input.scope === 'new' ? 'new' : 'all',
    selections: takeoffSelectionsOf(input.selections),
  });
}
