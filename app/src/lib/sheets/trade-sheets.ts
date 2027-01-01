// EZD-738 (phase-07 EZD-738; Q-0179; Q-0763 "Plumbing (P1.0 fixture layout and on, then the riser diagram and
// fixture-unit table) and mechanical (M1.0 equipment and duct layout and on, then the equipment schedule and
// calculations) follow the same pattern"; Q-0780 "v1 mechanical sheets show equipment, registers and duct runs (M1.0)
// and the equipment schedule (M2.0), with no load or sizing calculation"; AC-EZD-738-1, -2;
// vault/build/assumptions/EZD-738.md Settled): the plumbing, mechanical and tile sheets of the permit set.
//
// A trade's sheets join the permit set only while the model has that trade's data and leave with the last of it:
// - Plumbing: a plumbing fixture (a fixture on the riser diagram, EZD-730, or one with supply and drain locations,
//   EZD-729). P1.0 Plumbing is the lowest floor's layout, P2.0 ... one per further floor ("Plumbing · <floor>"), and
//   the riser diagram + fixture units sheet follows the last layout (P2.0 with one floor).
// - Mechanical: an hvac object (air handler, condenser, register, exhaust fan; EZD-731, EZD-512) or a duct run
//   (EZD-743). M1.0 Mechanical and on per floor as plumbing; the equipment schedule follows the last layout.
// - Tile: a tile layout (EZD-733). A7.0 Tile layout under Architectural, with A7.1 ... for further floors
//   (architectural sheets keep decimals, Q-0763).
// Plumbing and Mechanical follow Electrical in the sheet list; A7.0 follows the last architectural sheet. The client
// set never holds them. Pure; no DOM.
//
// EZD-3075a (spec "Sheets and export" changed by audit decision 2; AC-EZD-3075a-1, -2): the new numbers. P-1 Plumbing
// plan, P-2 ... per further floor, then the riser sheet; M-1 and on the same way (kept until EZD-3091 removes them);
// A-5 Tile layout right after the A-4 Details series, A-5.1 ... for further floors; and K-1 Cabinet plan and K-2
// Cabinet elevations after the trades, in the set while the model has a cabinet. The old numbers (P1.0, A7.0) are not
// trade sheets.
//
// EZD-3091 (spec "Out of scope": mechanical sheets; audit decision 2; AC-EZD-3091-1, -2): the mechanical layout sheet
// and the equipment schedule sheet are gone. An air handler, a condenser, a register or a duct run brings no sheet;
// the mechanical layout itself (the Mechanical layer, its tools and code rules) stays. A saved set's M sheets are
// dropped when it is opened (withoutMechanicalSheets): their viewports and changed-viewport marks are left out.
import {
  parseStoredObject,
  plumbingDiagram,
  plumbingLocations,
  type FixtureObject,
  type SheetSetKind,
  type StoredObject,
} from '@ezdraft/geometry';
import type { Sheet, SheetFloor } from './sheet-set';

export type TradeFacts = { plumbing: boolean; tile: boolean; cabinet: boolean };
export const NO_TRADES: TradeFacts = { plumbing: false, tile: false, cabinet: false };

export type Trade = 'plumbing';

// Josh's wording (vault/build/assumptions/EZD-738.md Settled "Wording for Josh to confirm"). English only, like
// everything printed on a permit sheet (S13 Decision 7).
export const PLUMBING_SHEET_TITLE = 'Plumbing plan';
export const RISER_SHEET_TITLE = 'Riser diagram + fixture units';
export const TILE_SHEET = 'A-5';
export const TILE_SHEET_TITLE = 'Tile layout';
export const CABINET_PLAN_SHEET = 'K-1';
export const CABINET_PLAN_TITLE = 'Cabinet plan';
export const CABINET_ELEVATIONS_SHEET = 'K-2';
export const CABINET_ELEVATIONS_TITLE = 'Cabinet elevations';
const CABINET_SHEETS: readonly string[] = [CABINET_PLAN_SHEET, CABINET_ELEVATIONS_SHEET];

const PREFIX: Readonly<Record<Trade, string>> = { plumbing: 'P' };
const LAYOUT_TITLE: Readonly<Record<Trade, string>> = { plumbing: PLUMBING_SHEET_TITLE };
const LAST_TITLE: Readonly<Record<Trade, string>> = { plumbing: RISER_SHEET_TITLE };

/** The trade's first layout sheet: P-1. */
export const tradePlanSheet = (trade: Trade): string => `${PREFIX[trade]}-1`;

/** The sheet after the trade's last layout sheet (the riser): P-2 with one floor. */
export function tradeLastSheet(trade: Trade, floorCount: number): string {
  return `${PREFIX[trade]}-${Math.max(1, floorCount) + 1}`;
}

const TRADE_NUMBER = /^(P)-([1-9]\d*)$/;
// A-5 is the lowest floor's tile layout, A-5.1 the second floor's.
const TILE_NUMBER = /^A-5(?:\.([1-9]\d*))?$/;

function tradeOf(number: string): { trade: Trade; k: number } | null {
  const m = TRADE_NUMBER.exec(number);
  if (m === null) return null;
  return { trade: 'plumbing', k: Number(m[2]) };
}

/** Whether a sheet number is one of this ticket's sheets (P-*, A-5 and its floor copies, K-1, K-2). */
export function isTradeSheet(number: string | undefined): boolean {
  return (
    number !== undefined &&
    (TRADE_NUMBER.test(number) || TILE_NUMBER.test(number) || CABINET_SHEETS.includes(number))
  );
}

/**
 * The trade and floor (0 for the lowest) a plumbing layout sheet draws, or null when the number is not
 * a layout sheet of a model with this many floors.
 */
export function tradeLayoutFloor(
  number: string | undefined,
  floorCount: number,
): { trade: Trade; floor: number } | null {
  const t = number === undefined ? null : tradeOf(number);
  if (t === null || t.k > Math.max(1, floorCount)) return null;
  return { trade: t.trade, floor: t.k - 1 };
}

/** Whether the sheet is the riser diagram + fixture units sheet of a model with this many floors. */
export const isRiserSheet = (number: string | undefined, floorCount: number): boolean =>
  number !== undefined && number === tradeLastSheet('plumbing', floorCount);

// EZD-3091: a mechanical sheet a set saved before the removal may name (M-1, M-2 ..., a floor copy M-1.1).
const MECHANICAL_NUMBER = /^M-[1-9]\d*(?:\.[1-9]\d*)?$/;

/** Whether a sheet number is a removed mechanical sheet (M-1 Mechanical, M-2 Equipment schedule ...). */
export const isMechanicalSheet = (number: string | undefined): boolean =>
  number !== undefined && MECHANICAL_NUMBER.test(number);

type StoredViewportFields = {
  viewports?: readonly { sheet: string }[] | null;
  viewportSheets?: readonly string[] | null;
};

/**
 * EZD-3091 (AC-EZD-3091-2): a saved set's stored viewports without its M sheets': the viewports on an M sheet and the
 * M sheets' changed-viewport marks are dropped; every other sheet's keep their order and ids. Null stays null.
 */
export function withoutMechanicalSheets<T extends StoredViewportFields>(data: T): T {
  const out = { ...data };
  if (data.viewports) out.viewports = data.viewports.filter((v) => !isMechanicalSheet(v.sheet)) as T['viewports'];
  if (data.viewportSheets)
    out.viewportSheets = data.viewportSheets.filter((s) => !isMechanicalSheet(s)) as T['viewportSheets'];
  return out;
}

/** The floor (0 for the lowest) a tile layout sheet draws (A-5, A-5.1 ...), or null for any other sheet. */
export function tileSheetFloor(number: string | undefined): number | null {
  const m = number === undefined ? null : TILE_NUMBER.exec(number);
  return m === null ? null : Number(m[1] ?? 0);
}

// The objects as the facts read them: a stored object or the editor's value (type, schemaVersion, data).
type FactObject = { id: string; type: string; schema_version: number; data: unknown };

/** What the model holds of each trade (vault/build/assumptions/EZD-738.md Settled "When the sheets exist"). */
export function tradeFacts(objects: Iterable<FactObject>): TradeFacts {
  let tile = false;
  let cabinet = false;
  let plumbingFixture = false;
  const plumbingCandidates: { id: string; type: string; data: unknown }[] = [];
  for (const o of objects) {
    if (o.type === 'tile_layout') {
      if (parseStoredObject(o as StoredObject).ok) tile = true;
    } else if (o.type === 'cabinet_box') {
      // EZD-3075a: "K sheets are in the set when the model has a cabinet".
      if (!cabinet && parseStoredObject(o as StoredObject).ok) cabinet = true;
    } else if (o.type === 'fixture' || o.type === 'tile_shower') {
      const r = parseStoredObject(o as StoredObject);
      if (!r.ok) continue;
      if (r.object.type === 'fixture' && plumbingLocations(r.object as FixtureObject).length > 0)
        plumbingFixture = true;
      plumbingCandidates.push(r.object);
    }
  }
  const plumbing = plumbingFixture || plumbingDiagram(plumbingCandidates).rows.length > 0;
  return { plumbing, tile, cabinet };
}

/** The editor's objects (id → type, schemaVersion, data) as fact objects. */
export function* factObjectsOf(
  objects: Iterable<[string, { type: string; schemaVersion: number; data: unknown }]>,
): Iterable<FactObject> {
  for (const [id, v] of objects) yield { id, type: v.type, schema_version: v.schemaVersion, data: v.data };
}

function tradeSheets(trade: Trade, floors: readonly SheetFloor[]): Sheet[] {
  const p = PREFIX[trade];
  const title = LAYOUT_TITLE[trade];
  const out: Sheet[] = [{ number: tradePlanSheet(trade), title, group: trade, viewports: [] }];
  floors.slice(1).forEach((f, i) =>
    out.push({ number: `${p}-${i + 2}`, title: `${title} · ${f.name}`, group: trade, viewports: [] }),
  );
  out.push({ number: tradeLastSheet(trade, floors.length), title: LAST_TITLE[trade], group: trade, viewports: [] });
  return out;
}

const BEFORE_TILE = /^A-[0-4](?:\.[1-9]\d*)?$/;

function cabinetSheets(): Sheet[] {
  return [
    { number: CABINET_PLAN_SHEET, title: CABINET_PLAN_TITLE, group: 'cabinets', viewports: [] },
    { number: CABINET_ELEVATIONS_SHEET, title: CABINET_ELEVATIONS_TITLE, group: 'cabinets', viewports: [] },
  ];
}

function tileSheets(floors: readonly SheetFloor[]): Sheet[] {
  const out: Sheet[] = [{ number: TILE_SHEET, title: TILE_SHEET_TITLE, group: 'architectural', viewports: [] }];
  floors.slice(1).forEach((f, i) =>
    out.push({
      number: `${TILE_SHEET}.${i + 1}`,
      title: `${TILE_SHEET_TITLE} · ${f.name}`,
      group: 'architectural',
      viewports: [],
    }),
  );
  return out;
}

/**
 * The set's sheets with the trade sheets the model calls for. Any trade sheet already in `sheets` is dropped first,
 * so the result is the same however often it is applied; the client set never holds them.
 */
export function withTradeSheets(
  sheets: readonly Sheet[],
  kind: SheetSetKind,
  facts: TradeFacts,
  floors: readonly SheetFloor[],
): Sheet[] {
  const out = sheets.filter((s) => !isTradeSheet(s.number));
  if (kind !== 'permit') return out;
  if (facts.tile) {
    // Right after the cover, A-1 to A-4 and their copies and continuations (A-4.1 ...), else at the start.
    let at = -1;
    out.forEach((s, i) => {
      if (BEFORE_TILE.test(s.number)) at = i;
    });
    out.splice(at + 1, 0, ...tileSheets(floors));
  }
  const trades: Sheet[] = [
    ...(facts.plumbing ? tradeSheets('plumbing', floors) : []),
    ...(facts.cabinet ? cabinetSheets() : []),
  ];
  if (trades.length > 0) {
    // Before R-1 and X-1, which stay last.
    const at = out.findIndex((s) => s.group === 'renderings' || s.group === 'custom');
    out.splice(at < 0 ? out.length : at, 0, ...trades);
  }
  return out;
}
