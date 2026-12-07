// EZD-1615 (S19 Takeoff: Controls "Export CSV | Header or table | Material list CSV. | Export permission."; S19
// Decision 4 "The CSV includes cost columns only when the exporting user has See company costs; otherwise quantities
// only"; 13b R2; AC-EZD-1615-1 "A user without the permission gets a CSV with no cost columns";
// vault/build/assumptions/EZD-1615.md Settled "Format", "Cost columns", "Wording for Josh"): the Takeoff screen's CSV,
// built in the browser from the shown takeoff. Pure: no React, no DOM.
// - One header row, then one row per line with Room and Trade columns, sorted by room (model order, "Not in a room"
//   last) then trade (the table's trade order): the table's Group by Room order, flattened.
// - RFC 4180 cells, CRLF line ends; a cell starting with = + - @ (or a tab or return) gets a leading ' (as EZD-409's
//   cabinet schedule CSV), so a spreadsheet keeps it as text.
// - Unit cost and Cost columns only when `costs` is given (the member holds See company costs); without it the file
//   has quantities only.
import { groupLines, lineCost, qtyText, type TakeoffViewLine } from './takeoff-lines';

// A spreadsheet reads a cell that starts with = + - @ (or a tab or return) as a formula; a leading ' keeps it text.
const FORMULA_START = /^[=+\-@\t\r]/;

function csvCell(value: string): string {
  const s = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export type TakeoffCsvHeaders = {
  readonly room: string;
  readonly trade: string;
  readonly item: string;
  readonly source: string;
  readonly qty: string;
  readonly unit: string;
  readonly waste: string;
  readonly total: string;
  readonly order: string;
  readonly unitCost: string;
  readonly cost: string;
};

/** The words of each line's cells, as the table shows them (lazy/takeoff-screen/labels.ts). */
export type TakeoffCsvText = {
  readonly headers: TakeoffCsvHeaders;
  readonly room: (name: string | null) => string;
  readonly trade: (trade: string) => string;
  readonly item: (line: TakeoffViewLine) => string;
  readonly source: (line: TakeoffViewLine) => string;
  readonly unit: (unit: string) => string;
  /** "12 boxes"; null when the line has no order count. */
  readonly order: (line: TakeoffViewLine) => string | null;
};

/** With See company costs only: each line's unit cost (null: none known). */
export type TakeoffCsvCosts = { readonly unitCostOf: (line: TakeoffViewLine) => number | null };

/** Money as a plain number to the cent (no $ or thousands commas), so a spreadsheet reads it as a number. */
const moneyCell = (v: number | null): string => (v === null ? '' : v.toFixed(2));

/** The lines in the CSV's order: by room, then trade. */
export const takeoffCsvOrder = (lines: readonly TakeoffViewLine[]): TakeoffViewLine[] =>
  groupLines(lines, 'room').flatMap((g) => g.parts.flatMap((p) => p.lines));

export function takeoffCsv(
  lines: readonly TakeoffViewLine[],
  text: TakeoffCsvText,
  costs: TakeoffCsvCosts | null,
): string {
  const h = text.headers;
  const head = [h.room, h.trade, h.item, h.source, h.qty, h.unit, h.waste, h.total, h.order];
  if (costs !== null) head.push(h.unitCost, h.cost);
  const rows = takeoffCsvOrder(lines).map((l) => {
    const cells = [
      text.room(l.roomName),
      text.trade(l.trade),
      text.item(l),
      text.source(l),
      qtyText(l.qty, l.unit),
      text.unit(l.unit),
      l.waste === null || l.waste.pct === null ? '' : String(l.waste.pct),
      l.total === null ? '' : qtyText(l.total, l.unit),
      text.order(l) ?? '',
    ];
    if (costs !== null) {
      const each = costs.unitCostOf(l);
      cells.push(moneyCell(each), moneyCell(lineCost(l, each)));
    }
    return cells;
  });
  return `${[head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

// Characters a file name cannot hold on Windows or macOS.
const NOT_IN_FILE_NAME = /[\\/:*?"<>|]/g;

/** "{project} takeoff {source label}.csv", without characters a file name cannot hold. */
export const takeoffCsvName = (name: string): string =>
  `${name.replace(NOT_IN_FILE_NAME, '-').trim()}.csv`;
