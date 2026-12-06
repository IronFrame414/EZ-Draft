// EZD-738 (Q-0763 "Plumbing (P1.0 fixture layout and on, then the riser diagram and fixture-unit table) and mechanical
// (M1.0 equipment and duct layout and on, then the equipment schedule ...)"; R-012 section 6 recommendations 1, 2, 5;
// Q-0780 "the equipment schedule (M2.0), with no load or sizing calculation"; AC-EZD-738-1, -2): what the riser sheet
// (P2.0 with one floor) and the equipment schedule sheet (M2.0 with one floor) print, and how A7.0 shares its drawing
// area between the floor tile plan and the tiled wall elevations.
//
// Like the fixture schedule (fixture-schedule-table.ts), every table is a drawing list in paper inches (x right, y up,
// its top-left corner at 0,0), so the sheet preview (sheetSvg) and the PDF draw the same table at scale 1 (R7).
// - The riser sheet: the riser diagram of the whole model (packages/geometry plumbing/diagram.ts, EZD-730, in paper
//   inches; shrunk to fit, never enlarged) above its d.f.u. table: one row per fixture on the diagram (Existing and
//   New; Demo fixtures are not on it) with its floor, d.f.u. and trap size, and the New fixtures' total (P-126 "added
//   load").
// - The equipment schedule: one row per air handler, condenser and exhaust fan in the model (EZD-731, EZD-512), and per
//   fuel-burning appliance, heater and standby generator (EZD-655), with
//   its status, floor and plan size. No capacity, load or sizing column (Q-0780 moved those to v2).
// English only, like everything printed on a permit sheet (S13 Decision 7). Headings are wording for Josh to confirm
// (vault/build/assumptions/EZD-738.md). No DOM.
import {
  DRAWING_FONTS,
  SHEET_DIMENSION_PT,
  SHEET_NOTE_PT,
  drawingListBounds,
  measureTextPt,
  parseStoredObject,
  pipeSizeLabel,
  plumbingDiagram,
  plumbingKindLabel,
  type DrawingItem,
  type DrawingList,
  type ModelObject,
  type SheetArea,
  type SheetSize,
  type StoredObject,
} from '@ezdraft/geometry';
import { fitCellText } from './cabinet-schedule-table';
import { sheetDrawingArea, type SheetFloor } from './sheet-set';
import { isEquipmentScheduleSheet, isRiserSheet, tileSheetFloor } from './trade-sheets';

// Paper inches: each row, the cell padding, the gap between a table and the drawing above it.
export const TRADE_ROW_IN = 0.2;
export const TRADE_PAD_IN = 0.06;
export const TRADE_GAP_IN = 0.25;
// A table under a drawing takes at most this share of the drawing area's height (as the cabinet schedule on A4.0).
export const TRADE_TABLE_MAX_SHARE = 1 / 3;
const HEAD_ROWS = 2;

export const RISER_TABLE_TITLE = 'FIXTURE UNITS (DFU)';
export const RISER_TABLE_HEADERS = ['FIXTURE', 'STATUS', 'FLOOR', 'DFU', 'TRAP'] as const;
export const RISER_COLUMNS_IN: readonly number[] = [1.6, 0.8, 1.2, 0.5, 0.7];
export const RISER_TOTAL_TEXT = 'TOTAL DFU ADDED (NEW)';
export const RISER_TABLE_OBJECT_ID = 'riser-dfu-table';

export const EQUIPMENT_TABLE_TITLE = 'EQUIPMENT SCHEDULE';
export const EQUIPMENT_TABLE_HEADERS = ['EQUIPMENT', 'STATUS', 'FLOOR', 'SIZE (W x D)'] as const;
export const EQUIPMENT_COLUMNS_IN: readonly number[] = [1.6, 0.8, 1.2, 1.1];
export const EQUIPMENT_TABLE_OBJECT_ID = 'equipment-schedule';
export const EQUIPMENT_KIND_TEXT = {
  air_handler: 'Air handler',
  condenser: 'Condenser',
  exhaust_fan: 'Exhaust fan',
  // EZD-655 (Q-0789; phase-57 EZD-655 "they ... are rows on the M2.0 equipment schedule"; vault/build/assumptions/
  // EZD-655.md Settled wording row): the fuel-burning appliances, heaters and the standby generator.
  gas_furnace: 'Gas furnace',
  oil_furnace: 'Oil furnace',
  boiler: 'Boiler',
  gas_wall_furnace: 'Gas wall furnace',
  oil_wall_furnace: 'Oil wall furnace',
  unvented_gas_heater: 'Unvented gas heater',
  gas_unit_heater: 'Gas unit heater',
  infrared_heater: 'Infrared heater',
  solid_fuel_stove: 'Wood or pellet stove',
  fireplace_stove: 'Fireplace stove',
  sauna_heater: 'Sauna heater',
  generator: 'Standby generator',
} as const;
export type EquipmentKind = keyof typeof EQUIPMENT_KIND_TEXT;

export const STATUS_TEXT = { existing: 'Existing', new: 'New', demo: 'Demo' } as const;
// A cell with no value (a fixture the d.f.u. rules give none for).
export const NO_VALUE = '—';
const notShown = (title: string, n: number) => `${title} (${n} MORE NOT SHOWN)`;

// Inches as the plan prints a size: 24", 10.5".
const inches = (n: number) => `${Math.round(n * 100) / 100}"`;

const MONO = DRAWING_FONTS['dm-mono-400'];

type Table = { title: string; headers: readonly string[]; columnsIn: readonly number[]; objectId: string };

// A table of `rows` as a drawing list in paper inches, `width` wide; `hidden` rows that did not fit are named in the
// title.
export function tableList(table: Table, rows: readonly (readonly string[])[], width: number, hidden: number): DrawingList {
  const full = table.columnsIn.reduce((a, b) => a + b, 0);
  const cols = table.columnsIn.map((c) => (c * width) / full);
  const H = (rows.length + HEAD_ROWS) * TRADE_ROW_IN;
  const items: DrawingItem[] = [];
  const base = { layer: 'rooms', objectId: table.objectId } as const;
  const line = (x0: number, y0: number, x1: number, y1: number) =>
    items.push({ ...base, kind: 'line', role: 'dimension', from: { x: x0, y: y0 }, to: { x: x1, y: y1 } });
  // Left-aligned text in a cell: the drawing list centres text on its point, so the point is half the width in.
  const text = (value: string, x: number, row: number, maxIn: number, pt: number) => {
    const shown = fitCellText(value, maxIn - 2 * TRADE_PAD_IN, pt);
    if (shown === '') return;
    const w = measureTextPt(MONO, shown, pt);
    items.push({
      ...base,
      kind: 'text',
      text: shown,
      font: 'dm-mono-400',
      sizePt: pt,
      widthPt: w,
      at: { x: x + TRADE_PAD_IN + w / 72 / 2, y: -(row + 0.5) * TRADE_ROW_IN },
      rotationDeg: 0,
      align: 'center',
    });
  };
  line(0, 0, width, 0);
  line(width, 0, width, -H);
  line(width, -H, 0, -H);
  line(0, -H, 0, 0);
  for (let r = 1; r < rows.length + HEAD_ROWS; r++) line(0, -r * TRADE_ROW_IN, width, -r * TRADE_ROW_IN);
  const xs = [0];
  for (const c of cols) xs.push(xs[xs.length - 1]! + c);
  for (let c = 1; c < cols.length; c++) line(xs[c]!, -TRADE_ROW_IN, xs[c]!, -H);
  text(hidden > 0 ? notShown(table.title, hidden) : table.title, 0, 0, width, SHEET_DIMENSION_PT);
  table.headers.forEach((h, c) => text(h, xs[c]!, 1, cols[c]!, SHEET_NOTE_PT));
  rows.forEach((row, i) => row.forEach((value, c) => text(value, xs[c]!, i + HEAD_ROWS, cols[c]!, SHEET_NOTE_PT)));
  return { level: '', items, omitted: [] };
}

function parsed(objects: Iterable<StoredObject>): ModelObject[] {
  const out: ModelObject[] = [];
  for (const o of objects) {
    const r = parseStoredObject(o);
    if (r.ok) out.push(r.object);
  }
  return out;
}

const floorName = (floors: readonly SheetFloor[], level: string) =>
  floors.find((f) => f.id.toLowerCase() === level.toLowerCase())?.name ?? '';

// One drawing on a sheet: its list, its scale (paper inches per list unit) and its area; never with print marks.
export type SheetTable = { list: DrawingList; scale: number; area: SheetArea };

// ---- The riser sheet ----

// The d.f.u. table's rows: one per fixture on the riser, then the total of New fixtures.
export function riserTableRows(objects: Iterable<StoredObject>, floors: readonly SheetFloor[]): string[][] {
  const d = plumbingDiagram(parsed(objects), floors.map((f) => f.id));
  const rows = d.rows.map((r) => [
    plumbingKindLabel(r.kind),
    STATUS_TEXT[r.status],
    floorName(floors, r.level),
    r.dfu === null ? NO_VALUE : String(r.dfu),
    r.trapIn === null ? NO_VALUE : pipeSizeLabel(r.trapIn),
  ]);
  return rows.length === 0 ? [] : [...rows, [RISER_TOTAL_TEXT, '', '', String(d.newDfu), '']];
}

// Where a table of `count` rows goes at the bottom of the drawing area, and the part above it for the drawing.
function underPlan(size: SheetSize, count: number, columnsIn: readonly number[]) {
  const area = sheetDrawingArea(size);
  const width = Math.min(columnsIn.reduce((a, b) => a + b, 0), area.width);
  const fit = Math.max(1, Math.floor((area.height * TRADE_TABLE_MAX_SHARE) / TRADE_ROW_IN) - HEAD_ROWS);
  const shown = Math.min(count, fit);
  const h = (shown + HEAD_ROWS) * TRADE_ROW_IN;
  return {
    drawing: { ...area, height: area.height - h - TRADE_GAP_IN },
    table: { x: area.x, y: area.y + area.height - h, width, height: h },
    shown,
  };
}

// The drawing's scale in its area: its own size (1), or smaller to fit; never enlarged.
function fitScale(list: DrawingList, area: SheetArea): number {
  const b = drawingListBounds(list);
  if (b === null) return 1;
  const w = b.maxX - b.minX;
  const h = b.maxY - b.minY;
  return Math.min(1, w > 0 ? area.width / w : 1, h > 0 ? area.height / h : 1);
}

/**
 * What the riser sheet prints: the riser diagram above its d.f.u. table. Empty on any other sheet or with no fixture
 * on the riser.
 */
export function riserSheetFor(
  sheet: string,
  size: SheetSize,
  objects: Iterable<StoredObject>,
  floors: readonly SheetFloor[],
): SheetTable[] {
  if (!isRiserSheet(sheet, floors.length)) return [];
  const all = [...objects];
  const d = plumbingDiagram(parsed(all), floors.map((f) => f.id));
  if (d.rows.length === 0) return [];
  const rows = riserTableRows(all, floors);
  const plan = underPlan(size, rows.length, RISER_COLUMNS_IN);
  const diagram: DrawingList = { level: '', items: d.items, omitted: [] };
  const table: Table = {
    title: RISER_TABLE_TITLE,
    headers: RISER_TABLE_HEADERS,
    columnsIn: RISER_COLUMNS_IN,
    objectId: RISER_TABLE_OBJECT_ID,
  };
  return [
    { list: diagram, scale: fitScale(diagram, plan.drawing), area: plan.drawing },
    {
      list: tableList(table, rows.slice(0, plan.shown), plan.table.width, rows.length - plan.shown),
      scale: 1,
      area: plan.table,
    },
  ];
}

// ---- The equipment schedule ----

// The schedule's rows: one per air handler, condenser and exhaust fan (and EZD-655 fuel-burning kind), in model order.
export function equipmentRows(objects: Iterable<StoredObject>, floors: readonly SheetFloor[]): string[][] {
  const out: string[][] = [];
  for (const o of parsed(objects)) {
    if (o.type !== 'hvac') continue;
    const kind = o.data.attributes.kind;
    if (!Object.hasOwn(EQUIPMENT_KIND_TEXT, kind)) continue;
    out.push([
      EQUIPMENT_KIND_TEXT[kind as EquipmentKind],
      STATUS_TEXT[o.data.status],
      floorName(floors, o.data.level),
      `${inches(o.data.attributes.width)} x ${inches(o.data.attributes.depth)}`,
    ]);
  }
  return out;
}

/** What the equipment schedule sheet prints: the schedule at the top left of the drawing area; empty elsewhere. */
export function equipmentSheetFor(
  sheet: string,
  size: SheetSize,
  objects: Iterable<StoredObject>,
  floors: readonly SheetFloor[],
): SheetTable[] {
  if (!isEquipmentScheduleSheet(sheet, floors.length)) return [];
  const rows = equipmentRows(objects, floors);
  const area = sheetDrawingArea(size);
  const width = Math.min(EQUIPMENT_COLUMNS_IN.reduce((a, b) => a + b, 0), area.width);
  const fit = Math.max(0, Math.floor(area.height / TRADE_ROW_IN) - HEAD_ROWS);
  const shown = Math.min(rows.length, fit);
  const table: Table = {
    title: EQUIPMENT_TABLE_TITLE,
    headers: EQUIPMENT_TABLE_HEADERS,
    columnsIn: EQUIPMENT_COLUMNS_IN,
    objectId: EQUIPMENT_TABLE_OBJECT_ID,
  };
  return [
    {
      list: tableList(table, rows.slice(0, shown), width, rows.length - shown),
      scale: 1,
      area: { x: area.x, y: area.y, width, height: (shown + HEAD_ROWS) * TRADE_ROW_IN },
    },
  ];
}

// ---- A7.0 ----

// The share of the drawing area the tiled wall elevations take, under the floor tile plan.
export const TILE_WALLS_SHARE = 0.45;

/** The floor (its id) a tile sheet draws: A7.0 the lowest, A7.1 the second ...; null on any other sheet. */
export function tileSheetLevel(sheet: string, floors: readonly SheetFloor[]): string | null {
  const k = tileSheetFloor(sheet);
  if (k === null) return null;
  return floors[k]?.id ?? floors[0]?.id ?? null;
}

/**
 * The wall faces with a tile layout on a floor, as the Proposed view shows them (no Demo wall or layout): each once,
 * in model order, as "<wall id lower-cased>|<side>". A face whose wall is gone or on another floor is left out (the
 * elevations of packages/geometry elevations/wall-elevation.ts draw the same faces).
 */
export function wallTileFaces(objects: Iterable<StoredObject>, level: string): string[] {
  const all = parsed(objects).filter((o) => (o.data as { status?: unknown }).status !== 'demo');
  const lvl = level.toLowerCase();
  const walls = new Set(
    all.filter((o) => o.type === 'wall' && o.data.level.toLowerCase() === lvl).map((o) => o.id.toLowerCase()),
  );
  const out: string[] = [];
  for (const o of all) {
    if (o.type !== 'tile_layout' || o.data.level.toLowerCase() !== lvl) continue;
    const h = o.data.geometry.host;
    if (h.kind !== 'wall' || !walls.has(h.wallId.toLowerCase())) continue;
    const key = `${h.wallId.toLowerCase()}|${h.side}`;
    if (!out.includes(key)) out.push(key);
  }
  return out;
}

/**
 * How a tile sheet shares its drawing area: the plan viewports above, the tiled wall elevations below when the floor
 * has any (`walls` null with none).
 */
export function tileSheetPlan(size: SheetSize, wallCount: number): { drawing: SheetArea; walls: SheetArea | null } {
  const area = sheetDrawingArea(size);
  if (wallCount <= 0) return { drawing: area, walls: null };
  const h = area.height * TILE_WALLS_SHARE;
  return {
    drawing: { ...area, height: area.height - h - TRADE_GAP_IN },
    walls: { ...area, y: area.y + area.height - h, height: h },
  };
}
