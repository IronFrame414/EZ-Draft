// EZD-706 (S13 Data shown "symbol key ("SYMBOLS USED ON THIS SHEET")"; S13 Validation "Key: only symbols and
// abbreviations actually used; updates when objects are added or removed; placement per set"; S13 Decision 8 "On every
// sheet" or "On cover only"; AC-EZD-706-1; vault/build/assumptions.md EZD-706): which key a sheet shows.
// - Every sheet: each plan sheet keys the symbols of the floor it draws (until viewports, EZD-703, narrow what each
//   sheet shows); a sheet with no plan uses no symbols, so it has no key.
// - Cover only: the cover (A0.0) keys the symbols of the whole model, under the set heading; no other sheet has one.
// EZD-3090a: the RCP sheet (EZD-708a) is gone from the set, so no sheet keys by the RCP's objects.
// A key with no symbols is not drawn. The set's placement is the live sheet_set object's when the model holds one.
// EZD-2176 (09h Key "each set shows only the symbols and abbreviations used"; AC-EZD-2176-1): under the symbols, an
// ABBREVIATIONS list of the library abbreviations (lib/sheets/sheet-abbreviations.ts) the sheet's notes use (text
// notes, keynotes, callout labels; on A0.0 also the cover's notes); with the key on the cover only, those of the whole
// set. Every sheet: a sheet with no plan carries a key when its notes use an abbreviation. A key with neither symbols
// nor abbreviations is not drawn.
// EZD-2177 (09h Key "each set shows only the symbols ... used"; AC-EZD-2177-1): on every sheet, a sheet keys the
// symbols its own plan viewports draw: each viewport's floor (lazy/sheets/renderer.ts resolveOpenFloor, the lowest
// when it names none) and the statuses its view shows (lib/sheets/viewport.ts viewShows; a Demo wall in the Existing
// view draws, and is keyed, as an existing wall). The viewports are the live sheet_set's, else the set's own, else the
// sheet's defaults (lib/sheets/viewport.ts sheetViewports); so the second floor's A3.1 keys floor 2, the PDF the same.
// EZD-3087 (spec additions 2026-12-19-model-2-5d-build-spec.md "Every sheet carries" "Legend on discipline sheets: each
// symbol used on the sheet, its name and count"; AC-EZD-3087-1 to -4; vault/build/assumptions/EZD-3087.md): on the
// discipline sheets, the electrical layouts (E-1, E-2 ... per further floor) and the plumbing layouts (P-1, P-2 ...),
// the key lists only what the sheet draws, each symbol with the number of items drawn with it (`counts`). What is drawn
// is read from the sheet's own drawing: `drawn`, the object ids of its plan drawing (the preview's sheet job, the PDF's
// printed lists), so the legend cannot disagree with the plan; an item counts once however many marks it draws. Until
// a drawing is given (the preview before its first draw) the key reads the viewports' objects, as before, with counts.
// P-1 gains a key with this. The other sheets' keys are unchanged and carry no counts.
import {
  DEDICATED_CIRCUIT_KEY_ID,
  DEVICE_PLAN_SYMBOL,
  P1_FIXTURE_SYMBOLS,
  SUPPLY_DRAIN_KEY_ID,
  symbolIdOf,
  SYSTEM_SYMBOLS,
  parseStoredObject,
  usedSymbols,
  type KeyPlacement,
  type ModelObject,
  type SheetAnnotation,
  type SheetSetKind,
  type SystemSymbol,
} from '@ezdraft/geometry';
import { listFloors, resolveOpenFloor } from '../../editor/floors/floors';
import type { Objects } from '../../editor/model/patches';
import { COVER_SHEET, electricalLayoutFloor, floorCopyOf, type SheetFloor } from '../../lib/sheets/sheet-set';
import { sheetViewports, viewDrawsAs, viewShows } from '../../lib/sheets/viewport';
import { tradeLayoutFloor } from '../../lib/sheets/trade-sheets';
import {
  abbreviationLibrary,
  annotationTexts,
  coverNoteTexts,
  usedAbbreviations,
  type Abbreviation,
} from '../../lib/sheets/sheet-abbreviations';
import type { SetNotes } from '../../lib/sheets/sheet-set';
import type { SheetSetData, SheetView } from '@ezdraft/geometry';
import { catalogSymbolDrawing, type SheetPlanSymbols } from '../../lib/sheets/catalog-symbols';

export { COVER_SHEET };

// The key box in paper inches and its text sizes (09h: labels at the 3/32" note size, the title one size up). Kept here,
// with no React, so the PDF export (server/jobs/pdf-export/cover-pdf.ts, EZD-2110) lays the key out as SymbolKey.tsx.
export const KEY_TITLE_PT = 9;
export const KEY_LABEL_PT = 6.75;
export const KEY_PAD_IN = 0.15;
export const KEY_HEAD_IN = 0.4;
export const KEY_ROW_IN = 0.3;
// A row's mark swatch.
export const KEY_SWATCH_W_IN = 0.5;
export const KEY_SWATCH_H_IN = 0.2;

// The key's height for n rows, paper inches.
export function symbolKeyHeight(rows: number): number {
  return KEY_HEAD_IN + rows * KEY_ROW_IN + KEY_PAD_IN;
}

export type SheetKeyScope = 'sheet' | 'set';
// EZD-2176: `abbreviations` is absent when the key lists none.
// EZD-3087: `counts` (symbol id to the number of items drawn with it) is present only on the discipline sheets.
export type SheetKey = {
  scope: SheetKeyScope;
  symbols: SystemSymbol[];
  abbreviations?: Abbreviation[];
  counts?: Readonly<Record<string, number>>;
};

// EZD-2176: the key's rows: one per symbol, then, when it lists abbreviations, the ABBREVIATIONS line and one row each.
export function sheetKeyRows(key: SheetKey): number {
  const n = key.abbreviations?.length ?? 0;
  return key.symbols.length + (n > 0 ? 1 + n : 0);
}
// The key's height, paper inches (the preview, the cover layout and the PDF use this one).
export function sheetKeyHeight(key: SheetKey): number {
  return symbolKeyHeight(sheetKeyRows(key));
}

// Board S13Sheets "SYMBOL KEY" and "SYMBOLS USED ON THIS SHEET"; the set heading is wording for Josh to confirm.
// Sheet text, English only (S13 Decision 7).
export const SYMBOL_KEY_TITLE = 'SYMBOL KEY';
export function symbolKeyHeading(scope: SheetKeyScope): string {
  return scope === 'sheet' ? 'SYMBOLS USED ON THIS SHEET' : 'SYMBOLS USED IN THIS SET';
}
// EZD-2176: the line over the abbreviation rows (wording for Josh to confirm, vault/build/assumptions/EZD-2176.md).
export const ABBREVIATIONS_TITLE = 'ABBREVIATIONS';

function parsed(objects: Objects): ModelObject[] {
  const out: ModelObject[] = [];
  for (const [id, v] of objects) {
    const r = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
    if (r.ok) out.push(r.object);
  }
  return out;
}

// The set's placement: the live sheet_set object of the kind (lowest id) when the model holds one, else `fallback`.
export function livePlacement(objects: readonly ModelObject[], kind: SheetSetKind, fallback: KeyPlacement): KeyPlacement {
  let hit: { id: string; placement: KeyPlacement } | null = null;
  for (const o of objects)
    if (o.type === 'sheet_set' && o.data.kind === kind && (hit === null || o.id < hit.id))
      hit = { id: o.id, placement: o.data.keyPlacement };
  return hit?.placement ?? fallback;
}

// EZD-2176: what the abbreviations are read from. `abbreviations` is the company's own list (the system list is always
// in); `annotations` the set's sheet notes (the live set's); `notes` the cover's notes. Absent: none.
export type SheetKeyText = {
  abbreviations?: readonly Abbreviation[];
  annotations?: readonly SheetAnnotation[];
  notes?: SetNotes | null;
  // EZD-3087: the object ids the sheet's plan drawing holds (SheetSvg.shown, or the printed lists' item ids). Absent:
  // no drawing yet, so the viewports' objects are read.
  drawn?: readonly string[];
  // EZD-2244: the plan symbols of the catalog items the model links, as the sheet's drawing was given them (the
  // preview's sheet job request, the PDF's plan context). Absent: none, as the drawing then draws none.
  planSymbols?: SheetPlanSymbols | null;
};

// EZD-2177: the set's stored viewports, as the Sheets screen and the PDF read them (viewport-edit.ts setData): the
// live sheet_set object's of the kind (lowest id) when the model holds one, else the set's own.
type SetViewports = Pick<SheetSetData, 'viewports' | 'viewportSheets'>;
function liveViewports(objects: readonly ModelObject[], set: KeySet): SetViewports {
  let hit: { id: string; data: SetViewports } | null = null;
  for (const o of objects)
    if (o.type === 'sheet_set' && o.data.kind === set.kind && (hit === null || o.id < hit.id))
      hit = { id: o.id, data: o.data };
  if (hit !== null) return hit.data;
  const out: SetViewports = {};
  if (set.viewports != null) out.viewports = set.viewports;
  if (set.viewportSheets != null) out.viewportSheets = set.viewportSheets;
  return out;
}

// EZD-2177: whether a sheet keys plan symbols: the floor-plan sheets and their floor copies (A1.0 ... A6.0, A1.1 ...)
// and the electrical layouts (E1.0, and E2.0 ... on further floors). The trade, tile, elevation and schedule sheets
// key none, as before (vault/build/assumptions/EZD-2177.md).
function keysPlan(sheet: string, floors: number): boolean {
  return floorCopyOf(sheet) !== null || disciplineOf(sheet, floors) !== null;
}

// EZD-3087: which discipline sheet this is, or null for a sheet that is not one.
type Discipline = 'electrical' | 'plumbing';
function disciplineOf(sheet: string, floors: number): Discipline | null {
  if (electricalLayoutFloor(sheet, floors) !== null) return 'electrical';
  return tradeLayoutFloor(sheet, floors)?.trade === 'plumbing' ? 'plumbing' : null;
}

// EZD-3087: how many items use each system symbol, keyed by symbol id. An item counts once however many marks it draws
// (ids compared without case), so two items stacked at one spot count one each. Kept here, in the lazy Sheets code,
// so the editor's first load (geometry's symbol-key.ts) does not grow (CLAUDE.md rule 11).
export function symbolCounts(objects: readonly ModelObject[]): Map<string, number> {
  const library = new Set(SYSTEM_SYMBOLS.map((s) => s.id));
  const ids = new Map<string, Set<string>>();
  for (const o of objects) {
    const id = symbolIdOf(o);
    if (id === null || !library.has(id)) continue;
    let seen = ids.get(id);
    if (seen === undefined) ids.set(id, (seen = new Set()));
    seen.add(o.id.toLowerCase());
  }
  return new Map([...ids].map(([id, seen]) => [id, seen.size]));
}

// EZD-3087: the objects a discipline sheet draws: those its drawing holds; with no drawing given, all of them.
function drawnOn(objects: readonly ModelObject[], drawn: readonly string[] | undefined): ModelObject[] {
  if (drawn === undefined) return [...objects];
  const ids = new Set(drawn.map((id) => id.toLowerCase()));
  return objects.filter((o) => ids.has(o.id.toLowerCase()));
}

// An object as a view draws it: its status as the view shows it (viewDrawsAs), or null when the view leaves it out.
function inView(o: ModelObject, view: SheetView): ModelObject | null {
  const status = (o.data as { status?: unknown }).status;
  if (!viewShows(view, status)) return null;
  if (status !== 'existing' && status !== 'demo' && status !== 'new') return o;
  const drawn = viewDrawsAs(view, status);
  return drawn === status ? o : ({ ...o, data: { ...o.data, status: drawn } } as ModelObject);
}

// EZD-2177: the symbols a sheet's plan viewports draw, in library order. EZD-3087: on a discipline sheet, with the
// count of each.
function viewportSymbols(
  objects: Objects,
  all: readonly ModelObject[],
  set: KeySet,
  sheet: string,
  drawnIds?: readonly string[],
  planSymbols?: SheetPlanSymbols | null,
): Pick<SheetKey, 'symbols' | 'counts'> {
  const floors: SheetFloor[] = listFloors(objects).map((f) => ({ id: f.id, name: f.name }));
  if (!keysPlan(sheet, floors.length)) return { symbols: [] };
  const drawn: ModelObject[] = [];
  const discipline = disciplineOf(sheet, floors.length);
  // EZD-2244: the library symbol each catalog-linked appliance or appliance space printed, worked out by the function
  // that draws them (lib/sheets/catalog-symbols.ts catalogSymbolDrawing), with the plan symbols the drawing had.
  const printed = new Map<string, string>();
  for (const vp of sheetViewports(liveViewports(all, set), sheet, floors)) {
    if (vp.kind !== 'plan') continue;
    const level = resolveOpenFloor(objects, vp.level);
    if (level === null) continue;
    if (discipline !== null) {
      const viewed = all.flatMap((o) => inView(o, vp.view) ?? []);
      const d = catalogSymbolDrawing(viewed, level, discipline, planSymbols ?? undefined, KEY_LABEL_PT);
      for (const [id, symbol] of d.printed) printed.set(id, symbol);
    }
    const want = level.toLowerCase();
    for (const o of all) {
      const on = (o.data as { level?: unknown }).level;
      if (typeof on !== 'string' || on.toLowerCase() !== want) continue;
      const shown = inView(o, vp.view);
      if (shown !== null) drawn.push(shown);
    }
  }
  if (discipline === null) return { symbols: usedSymbols(drawn) };
  return disciplineKey(drawnOn(drawn, drawnIds), all, discipline, printed);
}

// EZD-2244 (spec readiness audit 2027-01-02 R5; AC-EZD-2244-1 to -3; vault/build/assumptions/EZD-2244.md): a discipline
// sheet's rows are the symbols it draws, each drawn as the sheet draws it:
// - P-1 draws a sink, toilet, tub or prefab shower with its library symbol (P1_FIXTURE_SYMBOLS), so its row shows
//   that symbol, and each water and drain point with the supply and drain tag, one tag per spot (plumbing-sheet
//   utilityTags), so they count in the Supply and drain row, one per spot.
// - A catalog-linked appliance or cabinet box, or an appliance space that created a circuit or a supply and drain,
//   counts once in the row of the library symbol it printed (`printed`, from catalogSymbolDrawing): Dedicated circuit
//   and Supply and drain, or the device or P-1 fixture row whose symbol it is. A water or drain point its appliance's
//   tag stands for draws no tag of its own (plumbing-sheet), so it is not counted.
// An item counts once in each row it draws in.
const spotOf = (o: ModelObject): string => {
  const p = (o.data as { geometry?: { point?: { x: number; y: number } } }).geometry?.point;
  return p === undefined ? o.id.toLowerCase() : `${p.x.toFixed(3)},${p.y.toFixed(3)}`;
};
const taggedPoint = (o: ModelObject): boolean =>
  o.type === 'utility_point' && (o.data.attributes.kind === 'water' || o.data.attributes.kind === 'drain');

// The key row of a library symbol a catalog item printed; null for one the key has no row for (the cabinet box, the
// ceiling fixture).
function printedRow(symbol: string, discipline: Discipline): string | null {
  if (symbol === 'dedicated_circuit') return DEDICATED_CIRCUIT_KEY_ID;
  if (symbol === 'supply_drain_tag') return SUPPLY_DRAIN_KEY_ID;
  for (const [kind, id] of Object.entries(DEVICE_PLAN_SYMBOL)) if (id === symbol) return `device.${kind}`;
  if (discipline === 'plumbing')
    for (const [kind, id] of Object.entries(P1_FIXTURE_SYMBOLS)) if (id === symbol) return `fixture.${kind}`;
  return null;
}

function disciplineKey(
  shown: readonly ModelObject[],
  all: readonly ModelObject[],
  discipline: Discipline,
  printed: ReadonlyMap<string, string>,
): Pick<SheetKey, 'symbols' | 'counts'> {
  const library = new Set(SYSTEM_SYMBOLS.map((s) => s.id));
  // The water and drain points an appliance's printed tag stands for (the drawing leaves their own tags out).
  const covered = new Set<string>();
  if (discipline === 'plumbing')
    for (const o of all) {
      const src = (o.data as { attributes?: { sourceCabinetId?: unknown } }).attributes?.sourceCabinetId;
      if (taggedPoint(o) && typeof src === 'string' && printed.has(src.toLowerCase())) covered.add(o.id.toLowerCase());
    }
  const counts = new Map<string, Set<string>>();
  const count = (id: string, who: string) => {
    if (!library.has(id)) return;
    let seen = counts.get(id);
    if (seen === undefined) counts.set(id, (seen = new Set()));
    seen.add(who);
  };
  for (const o of shown) {
    const lower = o.id.toLowerCase();
    if (discipline === 'plumbing' && taggedPoint(o)) {
      if (!covered.has(lower)) count(SUPPLY_DRAIN_KEY_ID, `spot:${spotOf(o)}`);
      continue;
    }
    const id = symbolIdOf(o);
    if (id !== null) count(id, lower);
    const symbol = printed.get(lower);
    const row = symbol === undefined ? null : printedRow(symbol, discipline);
    if (row !== null) count(row, lower);
  }
  const symbols = SYSTEM_SYMBOLS.filter((s) => counts.has(s.id)).map((s): SystemSymbol => {
    if (discipline !== 'plumbing' || !s.id.startsWith('fixture.')) return s;
    const kind = s.id.slice('fixture.'.length);
    return Object.hasOwn(P1_FIXTURE_SYMBOLS, kind)
      ? { ...s, glyph: { kind: 'symbol', id: P1_FIXTURE_SYMBOLS[kind as keyof typeof P1_FIXTURE_SYMBOLS] } }
      : s;
  });
  return { symbols, counts: Object.fromEntries([...counts].map(([id, seen]) => [id, seen.size])) };
}

// The set the key is for. EZD-2177: with its stored viewports when it has them (the PDF's set data, the screen's
// summary); the model's live sheet_set object wins.
type KeySet = {
  kind: SheetSetKind;
  keyPlacement: KeyPlacement;
  viewports?: SheetSetData['viewports'] | null;
  viewportSheets?: SheetSetData['viewportSheets'] | null;
};

export function sheetSymbolKey(
  set: KeySet,
  sheet: string,
  objects: Objects,
  text: SheetKeyText = {},
): SheetKey | null {
  const all = parsed(objects);
  const placement = livePlacement(all, set.kind, set.keyPlacement);
  const library = abbreviationLibrary(text.abbreviations);
  const used = (scope: string | null, cover: boolean) =>
    usedAbbreviations(
      [...annotationTexts(text.annotations, scope), ...(cover ? coverNoteTexts(text.notes) : [])],
      library,
    );
  let key: SheetKey;
  if (placement === 'cover_only') {
    if (sheet !== COVER_SHEET) return null;
    key = { scope: 'set', symbols: usedSymbols(all) };
    const abbreviations = used(null, true);
    if (abbreviations.length > 0) key.abbreviations = abbreviations;
  } else {
    key = { scope: 'sheet', ...viewportSymbols(objects, all, set, sheet, text.drawn, text.planSymbols) };
    const abbreviations = used(sheet, sheet === COVER_SHEET);
    if (abbreviations.length > 0) key.abbreviations = abbreviations;
  }
  return key.symbols.length === 0 && key.abbreviations === undefined ? null : key;
}
